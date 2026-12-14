import assert from 'node:assert/strict';
import { parseWorkbook } from '../lib/conferencia-faturas/import';

let rows: any[] = [], revisions: any[] = [], previous: any = null, failAudit = false;
const tx = {
  faturaFreteLote: { findUnique: async () => previous, create: async () => ({ id: 'batch' }) },
  faturaFreteDocumento: {
    findMany: async () => rows,
    createMany: async ({ data }: any) => { rows.push(...data.map((r: any) => ({ ...r, version: 1 }))); },
  },
  faturaFreteRevisao: { createMany: async ({ data }: any) => { if (failAudit) throw new Error('audit failed'); revisions.push(...data); } },
  $executeRaw: async (sql: any) => {
    const updates = JSON.parse(sql.values[0]);
    let count = 0;
    for (const u of updates) {
      const row = rows.find(r => r.id === u.id && r.version === u.version);
      if (row) { row.payload = u.payload; row.version++; count++; }
    }
    return count;
  },
};
const prismaPath = require.resolve('../lib/prisma');
require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { __esModule: true, default: {
  $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => {
    const snapshot = JSON.stringify({ rows, revisions });
    try { return await fn(tx); } catch (e) { ({ rows, revisions } = JSON.parse(snapshot)); throw e; }
  },
} } } as NodeModule;

async function main() {
  const { commitImport } = await import('../lib/conferencia-faturas/repository');
  const preview = parseWorkbook(Buffer.from('FATURA;CTRC;EMISSAO;NF;PESO;FRETE;CIDADE;UF\n1;BSB123;14/11/2026;123;10;48,65;BRASILIA;DF'), 'test.csv', 'ACCERT');
  const result = await commitImport(preview, 'test', false, {}, true);
  assert.equal(result.created, 1);
  assert.equal(result.queued, 1);
  assert.equal(rows[0].payload.noteJob.status, 'pending');
  assert.equal(revisions.filter(r => r.action === 'AGENDAMENTO_SANTRI').length, 1);
  previous = { id: 'batch' };
  assert.equal((await commitImport(preview, 'test', false, {}, true)).queued, 0, 'duplicate import must not duplicate jobs');
  delete rows[0].payload.noteJob;
  assert.equal((await commitImport(preview, 'test', false, {}, true)).queued, 1, 'previously imported files must recover missing notes');
  previous = null;
  delete rows[0].payload.noteJob;
  assert.equal((await commitImport(preview, 'test', false, {}, true)).queued, 1, 'onlyNew must still queue existing incomplete documents');
  delete rows[0].payload.noteJob;
  rows[0].invoice = 'other';
  assert.equal((await commitImport(preview, 'test', false, {}, true)).queued, 0, 'invoice conflicts must not touch another invoice');
  rows = []; revisions = []; failAudit = true;
  await assert.rejects(commitImport(preview, 'test', false, {}, true), /audit failed/);
  assert.equal(rows.length, 0, 'failed transaction must not leave an import without its queue');
  console.log('Import queue: new, duplicate, only-new, conflicts and rollback OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
