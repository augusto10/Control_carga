import assert from 'node:assert/strict';
import { sign } from 'jsonwebtoken';
process.env.JWT_SECRET = 'segredo-somente-para-testes-de-conferencia';
let api: any = {};
try { api = require('../lib/conferencia-faturas/api'); } catch (e: any) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
assert.equal(typeof api.adminEndpoint, 'function', 'as APIs financeiras devem ter uma fronteira administrativa');
let accessed = false;
const handler = api.adminEndpoint(async (_req: any, res: any) => { accessed = true; return res.json({ data: true }); });
async function request(token?: string) {
  const result: any = { status: 200 }; const res: any = { setHeader() {}, status(n: number) { result.status = n; return res; }, json(body: any) { result.body = body; return res; } };
  await handler({ cookies: token ? { auth_token: token } : {}, headers: {}, method: 'GET' }, res); return result;
}
async function main() {
  assert.equal((await request()).status, 401); assert.equal(accessed, false);
  const secret = process.env.JWT_SECRET || 'seu_segredo_secreto';
  assert.equal((await request(sign({ id: 'u1', tipo: 'USUARIO' }, secret))).status, 403); assert.equal(accessed, false);
  assert.equal((await request(sign({ id: 'a1', tipo: 'ADMIN' }, secret))).status, 200); assert.equal(accessed, true);
  const failureHandler = api.adminEndpoint(async () => { throw Object.assign(new Error('mensagem interna'), { code: 'P1001' }); });
  const failure: any = { status: 200 }; const failureRes: any = { setHeader() {}, status(n: number) { failure.status = n; return failureRes; }, json(body: any) { failure.body = body; return failureRes; } };
  const previousNodeEnv = process.env.NODE_ENV, originalConsoleError = console.error;
  try {
    process.env.NODE_ENV = 'development'; console.error = () => {};
    await failureHandler({ cookies: { auth_token: sign({ id: 'a1', tipo: 'ADMIN' }, secret) }, headers: {}, method: 'GET' }, failureRes);
    assert.equal(failure.status, 500);
    assert.deepEqual(failure.body.error.diagnostic, { name: 'Error', code: 'P1001' });
    assert.equal(JSON.stringify(failure.body).includes('mensagem interna'), false);
  } finally {
    console.error = originalConsoleError;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv;
  }
  const production: any = { status: 200 };
  const productionRes: any = { setHeader() {}, status(n: number) { production.status = n; return productionRes; }, json(body: any) { production.body = body; return productionRes; } };
  const nodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production'; console.error = () => {};
    await failureHandler({ cookies: { auth_token: sign({ id: 'a1', tipo: 'ADMIN' }, secret) }, headers: {}, method: 'GET' }, productionRes);
    assert.equal(production.status, 500);
    assert.equal(production.body.error.diagnostic, undefined, 'detalhes de diagnóstico não devem chegar ao cliente em produção');
  } finally {
    console.error = originalConsoleError;
    if (nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = nodeEnv;
  }
  const { auditRequest } = require('../lib/conferencia-faturas/client');
  const originalFetch = global.fetch;
  const typeFailure: any = { status: 200 };
  const typeErrorHandler = api.adminEndpoint(async () => { throw new TypeError("Cannot read properties of undefined (reading 'findMany')"); });
  const typeFailureRes: any = { setHeader() {}, status(n: number) { typeFailure.status = n; return typeFailureRes; }, json(body: any) { typeFailure.body = body; return typeFailureRes; } };
  const typeNodeEnv = process.env.NODE_ENV, typeConsoleError = console.error;
  try {
    process.env.NODE_ENV = 'development'; console.error = () => {};
    await typeErrorHandler({ cookies: { auth_token: sign({ id: 'a1', tipo: 'ADMIN' }, secret) }, headers: {}, method: 'GET' }, typeFailureRes);
    assert.deepEqual(typeFailure.body.error.diagnostic, { name: 'TypeError', message: "Cannot read properties of undefined (reading 'findMany')" });
    global.fetch = async () => new Response(JSON.stringify(typeFailure.body), { status: 500 });
    await assert.rejects(auditRequest(''), /Cannot read properties of undefined \(reading 'findMany'\)/);
  } finally {
    global.fetch = originalFetch; console.error = typeConsoleError;
    if (typeNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = typeNodeEnv;
  }
  const { importBody, importBatchBody, reviewBody, filterSchema, syncBody } = api;
  assert.equal(importBody.safeParse({ filename: 'teste.xlsx', content: '!!!!', confirm: true }).success, false);
  const singleImport = importBody.safeParse({ filename: 'CSVssw0183ACC.sswweb', content: 'YWJjZA==' });
  assert.equal(singleImport.success, true);
  if (singleImport.success) assert.equal(singleImport.data.onlyNew, true, 'o modo seguro salva somente documentos novos por padrão');
  const batchImport = importBatchBody.safeParse({ files: [{ filename: 'CSVssw0183ACC.sswweb', content: 'YWJjZA==' }, { filename: 'CSVssw0183EGO.sswweb', content: 'YWJjZA==' }] });
  assert.equal(batchImport.success, true);
  if (batchImport.success) assert.equal(batchImport.data.onlyNew, true);
  assert.equal(importBatchBody.safeParse({ files: [{ filename: 'CSVssw0183ACC.sswweb', content: 'YWJjZA==' }] }).success, false);
  assert.equal(syncBody.safeParse({ ids: ['1', '2', '3', '4'] }).success, true);
  assert.equal(syncBody.safeParse({ ids: ['1', '2', '3', '4', '5'] }).success, false);
  assert.equal(reviewBody.safeParse({ id: 'x', version: 1, justification: '' }).success, false);
  assert.equal(filterSchema.safeParse({ start: '2026-02-31' }).success, false);
  assert.equal(filterSchema.safeParse({ start: '2026-05-01', end: '2026-04-01' }).success, false);
  assert.equal(filterSchema.safeParse({ carrier: 'OUTRA' }).success, false);
  const { normalizeSantriNote, matchSantriNote } = require('../lib/conferencia-faturas/santri');
  const { evaluateDocument } = require('../lib/conferencia-faturas/calculate');
  const { filterDocuments } = require('../lib/conferencia-faturas/report');
  const { attachErpNotesToFreightDocuments } = require('../lib/conferencia-faturas/report');
  const ref = { number: '123', series: '1', issuer: '28867081000140', key: null };
  const snapshot = normalizeSantriNote({ numero: '123', serie: '1', peso: 12.5, valor: 55, emitente: { cnpj: '28.867.081/0001-40' }, dataEmissao: '2026-04-01' });
  assert.equal(snapshot.valueCents, 5500); assert.equal(snapshot.weight, 12.5);
  assert.equal(matchSantriNote(ref, snapshot), true);
  assert.equal(matchSantriNote({ ...ref, issuer: '12345678000100' }, snapshot), false);
  assert.equal(matchSantriNote({ ...ref, series: null }, snapshot), false);
  assert.equal(matchSantriNote({ ...ref, issuer: null }, snapshot), false);
  assert.equal(matchSantriNote(ref, { ...snapshot, number: '124' }), false);
  assert.equal(matchSantriNote({ ...ref, key: '1'.repeat(44) }, { ...snapshot, key: '2'.repeat(44) }), false, 'chave divergente não permite fallback');
  assert.equal(normalizeSantriNote({ NUMERO_NOTA: 123, SERIE_NOTA: 1, VALOR_TOTAL_NOTA: 742.58, TOTAL_PESO: 31.48 }).valueCents, 74258, 'normalizar o campo real de valor da Santri');
  const erpNote = normalizeSantriNote({ NUMERO_NOTA: '00101409', SERIE_NOTA: '1', CNPJ_CPF: '11.168.171/0001-40', VALOR_TOTAL_NOTA: 742.58, TOTAL_PESO: 31.48, DATA_EMISSAO: '2026-11-12T00:00:00' });
  const sswDoc: any = { id: 'erp-ctrc', carrier: 'ACCERT', invoice: 'F1', ctrc: 'CTRC1', cte: 'CTE1', emissionDate: '2026-11-12', dueDate: null, city: 'BRASILIA', uf: 'DF', amountCents: 50000, transportWeight: 31.48, realWeight: null, transportMerchandiseCents: null, refs: [{ number: '101409', series: null, issuer: null, key: null }], notes: [{ ...erpNote, source: 'santri' }], historicalKind: null, historicalValidation: null, historicalFormulas: {}, extras: {}, source: { filename: 'ssw', sheet: 's', row: 1 }, issues: [], profile: null, variant: null };
  const erpEvaluation = evaluateDocument(sswDoc);
  assert.equal(erpEvaluation.expectedCents, 4865, 'NF do ERP deve permitir comparar automaticamente as tarifas do frete');
  assert.equal(erpEvaluation.kind, 'Frete mínimo');
  assert.equal(erpEvaluation.differenceCents, 45135);
  sswDoc.evaluation = erpEvaluation;
  assert.equal(filterDocuments([sswDoc], { start: '2026-11-01', end: '2026-11-30', dateType: 'noteDate' }).length, 1, 'filtro por emissão da NF deve manter notas ERP consultadas');
  const erpMatch = attachErpNotesToFreightDocuments([{ id: 'ctrc-1', refs: [{ number: '00101409', series: null, issuer: null, key: null }], notes: [] }], [
    { NOTA_FISCAL_ID: 1, NUMERO_NOTA: '101409', SERIE_NOTA: '1', CNPJ_CPF: '11.168.171/0001-40', VALOR_TOTAL_NOTA: 742.58, TOTAL_PESO: 31.48 },
  ]);
  assert.equal(erpMatch[0].notes[0].number, '101409', 'a NF identificada no CTRC deve receber dados do ERP pelo número, permitindo zeros à esquerda');
  const sameNumberDifferentDays = attachErpNotesToFreightDocuments([{ id: 'ctrc-date', refs: [{ number: '101409', series: null, issuer: null, key: null, date: '2026-04-01' }], notes: [] }], [
    { NOTA_FISCAL_ID: 1, NUMERO_NOTA: '101409', SERIE_NOTA: '1', CNPJ_CPF: '11168171000140', DATA_EMISSAO: '2026-04-01T00:00:00', VALOR_TOTAL_NOTA: 742.58, TOTAL_PESO: 31.48 },
    { NOTA_FISCAL_ID: 2, NUMERO_NOTA: '101409', SERIE_NOTA: '1', CNPJ_CPF: '22222222000100', DATA_EMISSAO: '2026-04-02T00:00:00', VALOR_TOTAL_NOTA: 900, TOTAL_PESO: 30 },
  ]);
  assert.equal(sameNumberDifferentDays[0].notes[0].valueCents, 74258, 'quando o ERP repete números, a emissão da NF deve identificar a nota correta');
  assert.equal(attachErpNotesToFreightDocuments([{ id: 'ctrc-2', refs: [{ number: '101409', series: null, issuer: null, key: null }], notes: [] }], [
    { NOTA_FISCAL_ID: 1, NUMERO_NOTA: '101409', SERIE_NOTA: '1', CNPJ_CPF: '11168171000140' },
    { NOTA_FISCAL_ID: 2, NUMERO_NOTA: '101409', SERIE_NOTA: '1', CNPJ_CPF: '22222222000100' },
  ])[0].notes.length, 0, 'número repetido sem série/emitente deve permanecer ambíguo');
  const service = require('../services/api-externa').apiExternaService;
  service.ensureAuthenticated = async () => true;
  service.apiInstance = { get: async (path: string) => {
    if (path.includes('/numero/')) throw Object.assign(new Error('API temporariamente indisponível'), { response: { status: 500 } });
    if (path === '/api/v1/notas-fiscais/completas') return { status: 200, data: { total: 1, data: [{ numero: '123', serie: '1', valor: 55, peso: 12.5, emitente: { cnpj: '28867081000140' } }] } };
    throw new Error('Rota inesperada');
  } };
  const fallback = await service.consultarNotaParaConferencia({ ...ref, date: '2026-04-01' }, 'teste', 'teste');
  assert.equal(fallback.numero, '123', 'erro por número pode usar consulta documentada por data com identidade estrita');
  delete process.env.JWT_SECRET;
  const unavailable = await request(sign({ id: 'a1', tipo: 'ADMIN' }, 'seu_segredo_secreto'));
  assert.equal(unavailable.status, 503, 'segredo ausente deve desabilitar a API');
  console.log('APIs: autenticação, autorização, validação e correspondência Santri OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
