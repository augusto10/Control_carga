import assert from 'node:assert/strict';
import { enqueueFreightNotes, finishNoteJob, needsFreightNotes } from '../lib/conferencia-faturas/note-job';
import { parseWorkbook } from '../lib/conferencia-faturas/import';
import type { FreightDocument } from '../lib/conferencia-faturas/types';

const document = parseWorkbook(Buffer.from('FATURA;CTRC;EMISSAO;NF;PESO;FRETE;CIDADE;UF\n1;BSB123;14/11/2026;123;10;48,65;BRASILIA;DF'), 'test.csv', 'ACCERT').documents[0];
assert.ok(document);
const now = new Date('2026-12-14T12:00:00Z');
const pending = enqueueFreightNotes(document, now);
assert.equal(pending.noteJob?.status, 'pending');
assert.equal(enqueueFreightNotes(pending), pending, 'reimport must not reset an existing job');
const running = { ...pending, noteJob: { ...pending.noteJob!, status: 'running' as const, attempts: 1, lease: 'lease' } };
assert.equal(enqueueFreightNotes(running), running);
assert.equal(finishNoteJob(running, now).nextAt, '2026-12-14T12:05:00.000Z');
assert.equal(finishNoteJob({ ...running, noteJob: { ...running.noteJob, attempts: 6 } }, now).status, 'blocked');
assert.equal(finishNoteJob({ ...running, refs: [] }, now).status, 'blocked');
assert.equal(enqueueFreightNotes({ ...running, noteJob: finishNoteJob({ ...running, refs: [] }, now) }).noteJob?.status, 'pending');

let stored: FreightDocument = running;
const repositoryPath = require.resolve('../lib/conferencia-faturas/repository');
require.cache[repositoryPath] = { id: repositoryPath, filename: repositoryPath, loaded: true, exports: {
  saveRevision: async (_id: string, _version: number, _actor: string, _action: string, _justification: string, change: (d: FreightDocument) => FreightDocument) => { stored = change(stored); return stored; },
} } as NodeModule;
let response: any[] | null = [{ NUMERO_NOTA: '123', SERIE: '1', CNPJ_EMITENTE: '28867081000140', DATA_EMISSAO: '2026-11-13', TOTAL_PESO: 10, VALOR_TOTAL_NOTA: 100 }];
const servicePath = require.resolve('../services/api-externa');
require.cache[servicePath] = { id: servicePath, filename: servicePath, loaded: true, exports: { apiExternaService: {
  listarNotasFiscaisPorPeriodo: async () => response,
  consultarNotaParaConferencia: async () => { throw new Error('direct endpoint unavailable'); },
} } } as NodeModule;
process.env.API_EXTERNA_USERNAME = 'test';
process.env.API_EXTERNA_PASSWORD = 'test';
async function main() {
  const { synchronizeFreightNotes } = await import('../lib/conferencia-faturas/sync-notes');
  await synchronizeFreightNotes([stored], 'test');
  assert.equal(stored.consultation?.status, 'ok');
  assert.equal(stored.noteJob?.status, 'done');
  assert.equal(stored.notes[0].valueCents, 10000);
  assert.equal(needsFreightNotes(stored), false);
  assert.equal(enqueueFreightNotes(stored), stored, 'complete documents must not be requeued');
  assert.equal(stored.refs[0].issuer, '28867081000140');
  const complete = stored;
  stored = { ...running, refs: complete.refs };
  await synchronizeFreightNotes([stored], 'test');
  assert.equal(stored.noteJob?.status, 'done', 'period fallback must recover a direct lookup failure');
  response = null;
  stored = { ...running, notes: complete.notes };
  await synchronizeFreightNotes([stored], 'test');
  assert.equal(stored.consultation?.status, 'error', 'ERP unavailable is not a missing note');
  assert.equal(stored.noteJob?.status, 'pending');
  assert.deepEqual(stored.notes, complete.notes, 'preserve snapshots after failure');
  response = [];
  stored = running;
  await synchronizeFreightNotes([stored], 'test');
  assert.equal(stored.consultation?.status, 'not_found');
  assert.equal(stored.noteJob?.status, 'pending');
  response = [
    { NUMERO_NOTA: '123', SERIE: '1', TOTAL_PESO: 1, VALOR_TOTAL_NOTA: 10 },
    { NUMERO_NOTA: '123', SERIE: '2', TOTAL_PESO: 2, VALOR_TOTAL_NOTA: 20 },
  ];
  stored = running;
  await synchronizeFreightNotes([stored], 'test');
  assert.equal(stored.consultation?.status, 'error');
  assert.deepEqual(stored.notes, running.notes, 'ambiguous notes must not be associated');
  stored = { ...running, refs: [] };
  await synchronizeFreightNotes([stored], 'test');
  assert.equal(stored.noteJob?.status, 'blocked', 'empty references must never be marked complete');
  console.log('Automatic notes: enqueue, retries, completion, fallback, ambiguity and preservation OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
