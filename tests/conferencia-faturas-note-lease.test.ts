// Opt-in PostgreSQL integration test; all writes target a temporary table.
import assert from 'node:assert/strict';
let statement = '', parameters: unknown[] = [];
const prismaPath = require.resolve('../lib/prisma');
require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { __esModule: true, default: {
  $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    statement = strings.reduce((sql, part, index) => sql + (index ? `$${index}` : '') + part, '');
    parameters = values;
    return [];
  },
} } } as NodeModule;
async function main() {
  const { processFreightNoteQueue } = await import('../lib/conferencia-faturas/note-worker');
  assert.deepEqual(await processFreightNoteQueue(), { processed: 0 });
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL for this integration test');
  const { Client } = require('pg');
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TEMP TABLE "FaturaFreteDocumento" (id text PRIMARY KEY, payload jsonb, version integer, "updatedAt" timestamptz) ON COMMIT DROP');
    await client.query('INSERT INTO "FaturaFreteDocumento" VALUES ($1, $2, 1, now())', ['test', { noteJob: { status: 'pending', attempts: 0, nextAt: '2000-01-01T00:00:00.000Z' } }]);
    assert.equal((await client.query(statement, parameters)).rowCount, 1);
    let row = (await client.query('SELECT * FROM "FaturaFreteDocumento"')).rows[0];
    assert.equal(row.payload.noteJob.status, 'running');
    assert.equal(row.payload.noteJob.attempts, 1);
    assert.equal(row.version, 2);
    assert.equal((await client.query(statement, parameters)).rowCount, 0, 'active lease must not be claimed twice');
    await client.query('UPDATE "FaturaFreteDocumento" SET payload = jsonb_set(payload, \'{noteJob,nextAt}\', $1::jsonb)', ['"2000-01-01T00:00:00.000Z"']);
    assert.equal((await client.query(statement, parameters)).rowCount, 1, 'interrupted worker must be recoverable');
    row = (await client.query('SELECT * FROM "FaturaFreteDocumento"')).rows[0];
    assert.equal(row.payload.noteJob.attempts, 2);
    console.log('PostgreSQL queue: atomic claim, active lease exclusion and expired lease recovery OK');
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
