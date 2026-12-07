// Sem --apply, apenas consulta o estado. Não executa outras migrações pendentes.
const { loadEnvConfig } = require('@next/env');
const { Client } = require('pg');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
loadEnvConfig(process.cwd());
// A conexão do aplicativo pode não ter CREATE no schema. Reutiliza a conexão
// direta de migração já configurada no projeto, sem alterar DATABASE_URL.
const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!connectionString || !/^postgres(?:ql)?:\/\//.test(connectionString)) {
  console.error('Configure DIRECT_URL com a conexão PostgreSQL direta para instalar a estrutura.');
  process.exit(1);
}
const client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
const migrationName = '20261126120000_conferencia_faturas';
const tables = ['FaturaFreteLote', 'FaturaFreteDocumento', 'FaturaFreteRevisao'];
const sql = readFileSync(resolve(__dirname, '../prisma/migrations', migrationName, 'migration.sql'), 'utf8');
const checksum = createHash('sha256').update(sql).digest('hex');
let stage = 'verificar estrutura';
async function status() {
  return (await client.query("SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename IN ('FaturaFreteLote','FaturaFreteDocumento','FaturaFreteRevisao')")).rows;
}
(async () => {
  await client.connect();
  const existing = await status();
  console.log(JSON.stringify({ migration: migrationName, tables: tables.map(name => ({ name, exists: existing.some(r => r.tablename === name) })), mode: process.argv.includes('--apply') ? 'apply' : 'read-only' }));
  if (!process.argv.includes('--apply')) { console.log('Consulta concluída. Para instalar SOMENTE esta migração: node scripts/instalar-conferencia-faturas.cjs --apply'); return; }
  if (existing.length === tables.length) { console.log('As três tabelas já existem. Nenhuma alteração realizada.'); return; }
  if (existing.length) throw new Error('Estrutura parcial encontrada. Interrompido para revisão; nenhuma alteração realizada.');
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL statement_timeout = '15s'");
    stage = 'bloquear instalação concorrente';
    await client.query('SELECT pg_advisory_xact_lock(26112026)');
    if ((await status()).length) throw new Error('Outra instalação alterou a estrutura. Execute novamente a consulta.');
    // Statements pertencem exclusivamente à migração estática acima, nunca a dados do usuário.
    for (const [index, statement] of sql.split(';').map(s => s.trim()).filter(Boolean).entries()) {
      stage = `criar estrutura (${index + 1})`;
      await client.query(statement);
    }
    stage = 'consultar histórico de migrações';
    const history = await client.query("SELECT to_regclass('\"_prisma_migrations\"')::text AS name");
    if (history.rows[0]?.name) {
      const rows = await client.query('SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 AND rolled_back_at IS NULL', [migrationName]);
      if (rows.rows.length) throw new Error('Existe registro anterior desta migração sem as tabelas. Revise o histórico antes de instalar.');
      stage = 'registrar migração';
      await client.query('INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, started_at, applied_steps_count) VALUES ($1, $2, CURRENT_TIMESTAMP, $3, CURRENT_TIMESTAMP, 1)', [randomUUID(), checksum, migrationName]);
    }
    stage = 'confirmar transação';
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
  console.log('Migração instalada: três tabelas novas; nenhum controle, nota ou frete existente foi alterado.');
})().catch(error => {
  // Mensagens do driver podem conter dados da conexão; não as imprimir.
  console.error('Instalação não concluída.', { stage, code: error.code || 'migration_failed' }); process.exitCode = 1;
}).finally(() => client.end());
