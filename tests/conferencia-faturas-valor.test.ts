import assert from 'node:assert/strict';
import { evaluateDocument } from '../lib/conferencia-faturas/calculate';
import { filterDocuments, summarize } from '../lib/conferencia-faturas/report';
import type { FreightDocument } from '../lib/conferencia-faturas/types';

const ref = { number: '123', series: '1', issuer: '12345678000100', key: null };
const document: FreightDocument = {
  id: '1', carrier: 'ACCERT', invoice: '1', ctrc: '1', cte: '', emissionDate: null, dueDate: null,
  city: 'BRASILIA', uf: 'DF', amountCents: 4865, transportWeight: 100, realWeight: null,
  transportMerchandiseCents: null, refs: [ref], notes: [{ ...ref, date: null, weight: 10, valueCents: 10000, source: 'santri' }],
  historicalKind: null, historicalValidation: null, historicalFormulas: {}, extras: {},
  source: { filename: 'teste', sheet: '', row: 1 }, issues: [], profile: null, variant: null,
};
const result = evaluateDocument(document);
assert.equal(result.status, 'CONFORME_REFERENCIA', 'peso diferente não torna o valor correto divergente');
assert.equal(result.weightDifference, 90, 'preservar a diferença de peso para consulta');
assert.equal(result.expectedCents, 4865);
assert.equal(evaluateDocument({ ...document, amountCents: 4866 }).status, 'CONFORME_REFERENCIA');
assert.equal(evaluateDocument({ ...document, amountCents: 4867 }).status, 'CONFORME_REFERENCIA');
assert.equal(evaluateDocument({ ...document, amountCents: 4863 }).status, 'DIVERGENTE');
assert.equal(evaluateDocument({ ...document, transportMerchandiseCents: 20000 }).status, 'CONFORME_REFERENCIA', 'check representa o valor do frete');
assert.equal(evaluateDocument({ ...document, notes: [{ ...document.notes[0], weight: null }] }).status, 'CONFORME_REFERENCIA', 'peso da loja não bloqueia uma referência calculável');
assert.equal(evaluateDocument({ ...document, transportWeight: 1000 }).status, 'DIVERGENTE', 'peso SSW continua participando do cálculo da tarifa');
assert.equal(evaluateDocument({ ...document, transportWeight: 1000, amountCents: 12345, manualExpectedCents: 12345 }).status, 'CONFORME_REFERENCIA', 'referência revisada também compara pelo valor');
assert.equal(evaluateDocument({ ...document, amountCents: 12347, manualExpectedCents: 12345 }).status, 'CONFORME_REFERENCIA');
assert.equal(evaluateDocument({ ...document, notes: [] }).status, 'PENDENTE_CONSULTA');
assert.equal(evaluateDocument({ ...document, uf: 'SP' }).status, 'PENDENTE_REGRA');
assert.equal(evaluateDocument({ ...document, extras: { pedagio: 100 } }).status, 'PENDENTE_REGRA');
assert.equal(filterDocuments([document], { status: 'CONFORME_REFERENCIA' }).length, 1);
assert.equal(filterDocuments([document], { status: 'DIVERGENTE' }).length, 0);
assert.equal(summarize([document]).divergent, 0);
assert.equal(summarize([document]).calculable, 1);

for (const [carrier, df, go] of [['ACCERT', 4865, 5515], ['DETAFRA', 4200, 4300], ['EXPRESSO_GOIAS', 4888, 5277]] as const) {
  for (const [uf, expected] of [['DF', df], ['GO', go]] as const) {
    const evaluated = evaluateDocument({ ...document, carrier, uf, transportWeight: 10, amountCents: expected });
    assert.equal(evaluated.expectedCents, expected, `${carrier}/${uf}: mínimo preservado`);
    assert.equal(evaluated.status, 'CONFORME_REFERENCIA');
  }
}
console.log('Conferência por valor: pesos informativos, tolerância, revisão, pendências, filtros e tarifas DF/GO OK');

assert.equal(evaluateDocument({ ...document, amountCents: 4965 }).status, 'CONFORME_REFERENCIA');
assert.equal(evaluateDocument({ ...document, amountCents: 4966 }).status, 'DIVERGENTE');
