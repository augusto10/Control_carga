import assert from 'node:assert/strict';
import { evaluateDocument } from '../lib/conferencia-faturas/calculate';
import type { FreightDocument } from '../lib/conferencia-faturas/types';
const ref = { number: '123', series: '1', issuer: '12345678000100', key: null };
const doc: FreightDocument = { id: '1', carrier: 'EXPRESSO_GOIAS', invoice: '1', ctrc: '1', cte: '', emissionDate: null, dueDate: null, city: 'BRASILIA', uf: 'DF', amountCents: 4798, transportWeight: 10, realWeight: null, transportMerchandiseCents: null, refs: [ref], notes: [{ ...ref, date: null, weight: 10, valueCents: 10000, source: 'santri' }], historicalKind: null, historicalValidation: null, historicalFormulas: {}, extras: {}, source: { filename: 'ssw', sheet: '', row: 1 }, issues: [], profile: 'MAIOR', variant: null };
assert.equal(evaluateDocument(doc).expectedCents, 4798, 'selecionar menor resultado das duas tarifas completas');
assert.equal(evaluateDocument(doc).status, 'CONFORME_REFERENCIA');
assert.equal(evaluateDocument({ ...doc, variant: 'PRINCIPAL' }).expectedCents, 4888);
assert.equal(evaluateDocument({ ...doc, variant: 'ALTERNATIVA' }).expectedCents, 4798);
assert.equal(evaluateDocument({ ...doc, notes: [{ ...doc.notes[0], valueCents: 1000000 }] }).expectedCents, 21054, 'para frete valor a principal é menor');
assert.equal(evaluateDocument({ ...doc, profile: null }).expectedCents, 4798);
assert.equal(evaluateDocument({ ...doc, uf: 'GO' }).expectedCents, 5180);
assert.equal(evaluateDocument({ ...doc, profile: 'PESO' }).expectedCents, 455);
assert.equal(evaluateDocument({ ...doc, profile: 'VALOR', notes: [{ ...doc.notes[0], valueCents: 1000000 }] }).expectedCents, 21054);
assert.equal(evaluateDocument({ ...doc, notes: [] }).expectedCents, null, 'não comparar sem notas');
const adjusted = evaluateDocument({ ...doc, amountCents: 9373, transportWeight: 210, notes: [{ ...doc.notes[0], weight: 210, valueCents: 173700 }], manualExpectedCents: 9373, manualExpectedJustification: 'Tarifa conferida com contrato' });
assert.equal(adjusted.expectedCents, 9373);
assert.equal(adjusted.status, 'CONFORME_REFERENCIA');
assert.equal(adjusted.kind, 'Frete peso', 'ajuste de valor deve preservar o tipo efetivo de frete');
assert.match(adjusted.reasons.join(' '), /Tarifa conferida com contrato/);
assert.equal(evaluateDocument({ ...doc, notes: [], manualExpectedCents: 9373 }).expectedCents, null, 'ajuste manual não resolve ausência de nota');
const { applyReview, currentIssues } = require('../lib/conferencia-faturas/review');
const missing: FreightDocument = { ...doc, uf: '', issues: ['UF ausente: informe o destino na revisão.', 'Série e emitente da NF não informados pelo relatório SSW; complete o vínculo antes de comparar.', 'Outro aviso'], refs: [{ ...ref, series: null, issuer: null }], notes: [], consultation: { status: 'not_found', at: '' } };
const corrected = applyReview(missing, { uf: 'GO', city: 'GOIANIA', refs: [ref] });
assert.equal(corrected.city, 'GOIANIA');
assert.equal(corrected.uf, 'GO');
assert.deepEqual(corrected.issues, ['Outro aviso']);
assert.equal(corrected.consultation, undefined);
assert.equal(currentIssues(missing).length, 3);
assert.deepEqual(currentIssues({ ...missing, uf: 'DF', notes: doc.notes }), ['Outro aviso'], 'avisos resolvidos pelo ERP devem desaparecer');
const retained = applyReview(doc, { refs: [{ ...ref, number: '000123', series: '001' }] });
assert.equal(retained.notes.length, 1, 'preservar nota compatível ao corrigir zeros da referência');
const { attachErpNotesToFreightDocuments } = require('../lib/conferencia-faturas/report');
const attached = attachErpNotesToFreightDocuments([missing], [{ NUMERO_NOTA: '123', SERIE_NOTA: '1', CNPJ_CPF: '12345678000100', VALOR_TOTAL_NOTA: 100, TOTAL_PESO: 10 }])[0];
assert.deepEqual(attached.issues, ['Outro aviso'], 'resolver avisos também após identificação automática do ERP e destino');
const { reviewBody } = require('../lib/conferencia-faturas/api');
assert.equal(reviewBody.safeParse({ id: '1', version: 1, justification: 'Corrigir tarifa', variant: null }).success, true, 'permitir salvar tarifa sem obrigar destino ainda ausente');
assert.equal(reviewBody.safeParse({ id: '1', version: 1, justification: 'Corrigir destino', uf: 'XX' }).success, false);
const validated = reviewBody.parse({ id: '1', version: 1, justification: 'Corrigir dados', uf: 'go', city: ' GOIANIA ', refs: [{ ...ref, date: '2026-12-01' }] });
assert.equal(validated.uf, 'GO');
assert.equal(validated.city, 'GOIANIA');
assert.equal(validated.refs[0].date, '2026-12-01', 'preservar data que desambigua o vínculo');
console.log('Tarifas alternativas e correções de revisão OK');

async function verifyEndpoint() {
  const repositoryPath = require.resolve('../lib/conferencia-faturas/repository');
  const originalModule = require.cache[repositoryPath];
  const originalSecret = process.env.JWT_SECRET;
  let saved: FreightDocument | undefined;
  require.cache[repositoryPath] = { id: repositoryPath, filename: repositoryPath, loaded: true, exports: {
    saveRevision: async (id: string, version: number, actor: string, action: string, justification: string, change: (d: FreightDocument) => FreightDocument) => {
      assert.equal(id, '1'); assert.equal(version, 1); assert.equal(actor, 'admin'); assert.equal(action, 'REVISAO'); assert.equal(justification, 'Corrigir destino e NF');
      saved = change(missing); return { ...saved, version: 2, evaluation: evaluateDocument(saved) };
    },
  } } as NodeModule;
  try {
    process.env.JWT_SECRET = 'revisao-teste';
    const { sign } = require('jsonwebtoken');
    const handler = require('../pages/api/conferencia-faturas/revisar').default;
    let response: any;
    let status = 200;
    const res: any = { setHeader() {}, status(code: number) { status = code; return res; }, json(value: unknown) { response = value; return res; } };
    await handler({ method: 'POST', headers: {}, cookies: { auth_token: sign({ id: 'admin', tipo: 'ADMIN' }, process.env.JWT_SECRET) }, body: {
      id: '1', version: 1, justification: 'Corrigir destino e NF', city: 'GOIANIA', uf: 'GO', refs: [ref], variant: 'ALTERNATIVA',
    } }, res);
    assert.equal(status, 200);
    assert.equal(saved?.city, 'GOIANIA'); assert.equal(saved?.uf, 'GO'); assert.equal(saved?.variant, 'ALTERNATIVA');
    assert.deepEqual(response.data.issues, ['Outro aviso']); assert.deepEqual(response.data.refs, [ref]);
    console.log('API de revisão: destino, notas, escolha de tarifa e histórico versionado OK');
  } finally {
    if (originalModule) require.cache[repositoryPath] = originalModule; else delete require.cache[repositoryPath];
    if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
  }
}
verifyEndpoint().catch(error => { console.error(error); process.exitCode = 1; });
