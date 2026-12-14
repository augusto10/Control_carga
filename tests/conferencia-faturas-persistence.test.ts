import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
const state = { lots: [] as any[], documents: [] as any[], revisions: [] as any[] };
let findManyCalls = 0;
let executeRawCalls = 0;
const createManyCalls = { lots: 0, documents: 0, revisions: 0 };
function matches(row: any, where: any): boolean {
  return Object.entries(where || {}).every(([key, v]: [string, any]) => key === 'OR' ? v.some((part: any) => matches(row, part)) : v && typeof v === 'object' && v.in ? v.in.includes(row[key]) : row[key] === v);
}
function table(key: keyof typeof state) { return {
  findUnique: async ({ where }: any) => structuredClone(state[key].find(r => matches(r, where)) || null),
  findMany: async ({ where, skip = 0, take }: any) => { findManyCalls++; return structuredClone(state[key].filter(r => matches(r, where)).slice(skip, take === undefined ? undefined : skip + take)); },
  create: async ({ data }: any) => { const row = { id: `${key}${state[key].length}`, version: 1, updatedAt: new Date(), ...structuredClone(data) }; state[key].push(row); return row; },
  createMany: async ({ data }: any) => { createManyCalls[key]++; for (const d of data) await table(key).create({ data: d }); return { count: data.length }; },
  updateMany: async ({ where, data }: any) => { const rows = state[key].filter(r => matches(r, where)); for (const r of rows) { const next = structuredClone(data); if (next.version?.increment) next.version = r.version + next.version.increment; Object.assign(r, next); } return { count: rows.length }; },
}; }
const db: any = { faturaFreteLote: table('lots'), faturaFreteDocumento: table('documents'), faturaFreteRevisao: table('revisions'), $transaction: async (fn: any, options?: { timeout?: number }) => {
  assert.ok(!options?.timeout || options.timeout <= 15000, 'a transação deve respeitar o limite de 15 segundos do banco de produção');
  const before = structuredClone(state); try { return await fn(db); } catch (e) { Object.assign(state, before); throw e; }
}, $executeRaw: async (query: any) => {
  executeRawCalls++;
  const updates = JSON.parse(query.values[0]);
  let count = 0;
  for (const update of updates) {
    const row = state.documents.find(document => document.id === update.id && document.version === update.expectedVersion);
    if (!row) continue;
    Object.assign(row, { carrier: update.carrier, invoice: update.invoice, ctrc: update.ctrc,
      emissionDate: update.emissionDate ? new Date(update.emissionDate + 'T00:00:00Z') : null,
      dueDate: update.dueDate ? new Date(update.dueDate + 'T00:00:00Z') : null,
      amountCents: update.amountCents, payload: update.payload, loteId: update.loteId, version: row.version + 1, updatedAt: new Date() });
    count++;
  }
  return count;
} };
const prismaPath = require.resolve('../lib/prisma');
require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { __esModule: true, default: db } } as any;
const { commitImport, inspectImport, saveRevision, listDocuments } = require('../lib/conferencia-faturas/repository');
const { parseWorkbook } = require('../lib/conferencia-faturas/import');
function file(amount = 50, invoice = 'ACC1') {
  const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([
    ['CTRC', 'CT-E', 'EMISSAO', 'REMETENTE', 'CIDADE', 'NF', 'PESO', 'FRETE'], ['BSB0001-1', '123', 46113, 'LOJA', 'BRASILIA', 123, 10, amount],
  ]), invoice); return parseWorkbook(XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }), 'fatura.xlsx');
}
async function main() {
  const original = file();
  assert.equal((await commitImport(original, 'a1', false, {})).created, 1);
  assert.equal((await commitImport(original, 'a1', false, {})).alreadyImported, true);
  assert.equal(state.documents.length, 1); assert.equal(state.revisions.length, 1);
  const changed = file(55), inspection = await inspectImport(changed);
  assert.equal(inspection.changed.length, 1);
  assert.equal(inspection.newCount, 0); assert.equal(inspection.skippedCount, 1);
  const lotsBeforeSkip = state.lots.length;
  const skippedChange = await commitImport(changed, 'a1', false, inspection.versions, true);
  assert.equal(skippedChange.created, 0); assert.equal(skippedChange.updated, 0); assert.equal(skippedChange.skipped, 1);
  assert.equal(state.documents[0].amountCents, 5000, 'o modo somente novos preserva documentos alterados já cadastrados');
  assert.equal(state.lots.length, lotsBeforeSkip, 'não cria lote quando não há documento novo');
  await assert.rejects(commitImport(changed, 'a1', false, {}), (e: any) => e.code === 'replace_required');
  assert.equal(state.lots.length, 1, 'conflito desfaz a criação do lote');
  await assert.rejects(commitImport(changed, 'a1', true, { [original.documents[0].id]: 9 }), (e: any) => e.code === 'stale_preview');
  const updated = await commitImport(changed, 'a1', true, inspection.versions);
  assert.equal(updated.updated, 1); assert.equal(state.documents[0].amountCents, 5500);
  assert.equal(state.revisions[1].before.amountCents, 5000); assert.equal(state.revisions[1].after.amountCents, 5500);
  const source = original.documents[0];
  const newDocument = { ...source, id: `${source.carrier}|MIXED|NEW0001-1`, invoice: 'MIXED', ctrc: 'NEW0001-1', amountCents: 7000 };
  const mixedPreview = { ...original, hash: 'only-new-mixed-test', filename: 'mixed.xlsx', documents: [source, newDocument] };
  const mixedResult = await commitImport(mixedPreview, 'a1', false, {}, true);
  assert.equal(mixedResult.created, 1); assert.equal(mixedResult.updated, 0); assert.equal(mixedResult.skipped, 1);
  assert.equal(state.documents[0].amountCents, 5500, 'a importação seletiva mantém a versão existente');
  assert.ok(state.documents.some(document => document.id === newDocument.id), 'a importação seletiva grava o documento novo');
  const invoiceConflict = file(55, 'ACC2'), conflictInspection = await inspectImport(invoiceConflict);
  assert.equal(conflictInspection.conflicts.length, 1); assert.equal(conflictInspection.skippedCount, 1);
  assert.equal(conflictInspection.syncDocumentIds[invoiceConflict.documents[0].id], undefined, 'documentos de outra fatura não são consultados pela sincronização automática');
  const conflictResult = await commitImport(invoiceConflict, 'a1', false, {}, true);
  assert.equal(conflictResult.created, 0); assert.equal(conflictResult.updated, 0); assert.equal(conflictResult.skipped, 1);
  assert.equal(state.documents[0].invoice, 'ACC1', 'um CTRC já associado a outra fatura não é alterado');
  const numericInvoiceDocument = { ...source, id: `${source.carrier}|71821|BSB71821-1`, invoice: '71821', ctrc: 'BSB71821-1' };
  const numericInvoicePreview = { ...original, hash: 'numeric-invoice-test', filename: 'numeric.xlsx', documents: [numericInvoiceDocument] };
  await commitImport(numericInvoicePreview, 'a1', false, {});
  const paddedInvoiceDocument = { ...numericInvoiceDocument, id: `${source.carrier}|0071821|BSB71821-1`, invoice: '0071821' };
  const paddedInvoicePreview = { ...numericInvoicePreview, hash: 'padded-numeric-invoice-test', documents: [paddedInvoiceDocument] };
  const paddedInvoiceInspection = await inspectImport(paddedInvoicePreview);
  assert.equal(paddedInvoiceInspection.documentIds[paddedInvoiceDocument.id], numericInvoiceDocument.id, 'a sincronização usa o ID persistido quando o número de fatura tem zeros à esquerda');
  assert.equal(paddedInvoiceInspection.conflicts.length, 0, 'zeros à esquerda não representam outra fatura');
  assert.equal(paddedInvoiceInspection.unchanged.length, 1, 'diferença de zeros à esquerda não altera o conteúdo importado');
  assert.equal(paddedInvoiceInspection.newCount, 0);
  const numericLotsBefore = state.lots.length, numericDocumentsBefore = state.documents.length;
  const skippedPaddedInvoice = await commitImport(paddedInvoicePreview, 'a1', false, {}, true);
  assert.equal(skippedPaddedInvoice.created, 0); assert.equal(skippedPaddedInvoice.skipped, 1);
  assert.equal(state.lots.length, numericLotsBefore); assert.equal(state.documents.length, numericDocumentsBefore);
  const paddedChangedDocument = { ...paddedInvoiceDocument, amountCents: 5200 };
  const paddedChangedPreview = { ...paddedInvoicePreview, hash: 'changed-padded-invoice-test', documents: [paddedChangedDocument] };
  const paddedChangedInspection = await inspectImport(paddedChangedPreview);
  await commitImport(paddedChangedPreview, 'a1', true, paddedChangedInspection.versions);
  assert.equal(state.documents.find(document => document.id === numericInvoiceDocument.id)?.amountCents, 5200, 'atualizações preservam o ID já persistido');
  assert.equal(state.documents.some(document => document.id === paddedChangedDocument.id), false, 'zeros à esquerda não criam um novo ID');
  const bulkCount = 202, expectedVersions: Record<string, number> = {};
  const bulkPreview = { ...original, hash: 'bulk-update-test', filename: 'bulk.xlsx', documents: Array.from({ length: bulkCount }, (_, i) => {
    const ctrc = `BSB${String(10000 + i).padStart(6, '0')}-1`, invoice = 'BULK';
    const document = { ...source, id: `${source.carrier}|${invoice}|${ctrc}`, invoice, ctrc, amountCents: 5100 };
    state.documents.push({ id: document.id, carrier: document.carrier, invoice, ctrc, emissionDate: new Date('2026-04-01T00:00:00Z'), dueDate: null,
      amountCents: 5000, payload: { ...document, amountCents: 5000 }, version: 1, updatedAt: new Date() });
    expectedVersions[document.id] = 1;
    return document;
  }) };
  const revisionsBefore = state.revisions.length, revisionBatchesBefore = createManyCalls.revisions, rawUpdatesBefore = executeRawCalls;
  const bulkUpdated = await commitImport(bulkPreview, 'a1', true, expectedVersions);
  assert.equal(bulkUpdated.updated, bulkCount);
  assert.equal(state.revisions.length, revisionsBefore + bulkCount, 'cada documento atualizado mantém uma revisão de auditoria');
  assert.equal(createManyCalls.revisions, revisionBatchesBefore + 1, 'as revisões das atualizações são gravadas em lote');
  assert.equal(executeRawCalls, rawUpdatesBefore + 1, 'as atualizações versionadas são executadas em uma única consulta SQL');
  const documentsBeforeDuplicate = state.documents.length;
  await assert.rejects(commitImport(file(55, 'ACC2'), 'a1', true, {}), (e: any) => e.code === 'duplicate_invoice');
  assert.equal(state.documents.length, documentsBeforeDuplicate);
  await assert.rejects(saveRevision(original.documents[0].id, 1, 'a2', 'REVISAO', 'Referência inicial', (d: any) => ({ ...d, profile: 'MAIOR' })), (e: any) => e.code === 'stale_document');
  const revisionsBeforeManual = state.revisions.length;
  await saveRevision(original.documents[0].id, 2, 'a2', 'REVISAO', 'Referência inicial', (d: any) => ({ ...d, profile: 'MAIOR' }));
  assert.equal(state.documents[0].version, 3); assert.equal(state.revisions.length, revisionsBeforeManual + 1);
  for (let i = 0; i < 1205; i++) {
    const invoice = `TEST${i}`, ctrc = `BSB${String(i).padStart(6, '0')}-1`;
    state.documents.push({ carrier: source.carrier, invoice, ctrc, emissionDate: new Date('2026-04-01T00:00:00Z'), dueDate: null, amountCents: source.amountCents,
      payload: { ...source, id: `${source.carrier}|${invoice}|${ctrc}`, invoice, ctrc }, version: 1, updatedAt: new Date() });
  }
  const beforeListCalls = findManyCalls;
  const listed = await listDocuments({ dateType: 'emissionDate' });
  assert.equal(listed.length, 1410, 'a listagem em blocos deve incluir todos os documentos');
  assert.equal(findManyCalls - beforeListCalls, 3, 'a listagem deve limitar cada resposta do banco para evitar o limite de 5 MB');
  console.log('Persistência: idempotência, atualização versionada, rollback e conflito entre faturas OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
