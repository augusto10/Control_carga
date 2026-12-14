require('@next/env').loadEnvConfig(process.cwd());
require('ts-node/register/transpile-only');
require('tsconfig-paths/register');
const fs = require('fs');
const path = require('path');
const { processFreightNoteQueue } = require('../lib/conferencia-faturas/note-worker');
const { Client } = require('pg');

const stateFile = path.join(process.cwd(), 'tmp/freight-audit/reprocess-progress.json');
const stopFile = path.join(process.cwd(), 'tmp/freight-audit/reprocess-stop');
const startedAt = new Date().toISOString();
let processed = 0, failures = 0;
async function counts() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  try {
    await client.connect();
    const result = await client.query(`SELECT carrier, payload->'noteJob'->>'status' AS status, count(*)::int AS count
      FROM "FaturaFreteDocumento" GROUP BY carrier, status ORDER BY carrier, status`);
    return result.rows;
  } finally { await client.end(); }
}
async function save(status, error) {
  fs.writeFileSync(stateFile, JSON.stringify({ status, startedAt, updatedAt: new Date().toISOString(), processed, failures,
    counts: await counts(), ...(error ? { error: String(error.message || error) } : {}) }, null, 2));
}
(async () => {
  await save('running');
  while (!fs.existsSync(stopFile)) {
    try {
      const result = await processFreightNoteQueue();
      if (!result.processed) { await save('waiting'); await new Promise(resolve => setTimeout(resolve, 60000)); continue; }
      processed++; failures = 0;
      if (processed % 25 === 0) await save('running');
    } catch (error) {
      failures++;
      await save('retrying', error);
      await new Promise(resolve => setTimeout(resolve, Math.min(300000, failures * 30000)));
    }
  }
  await save('stopped');
})().catch(async error => { await save('failed', error).catch(() => {}); process.exitCode = 1; });
