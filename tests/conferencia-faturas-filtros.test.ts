import assert from 'node:assert/strict';
import { filterDocuments } from '../lib/conferencia-faturas/report';
import type { FreightDocument, Filters } from '../lib/conferencia-faturas/types';

const ref = { number: '113031', series: '1', issuer: '08203581000170', key: null, date: '2026-11-13' };
const document: FreightDocument = {
  id: 'EBN001427-3', carrier: 'EXPRESSO_GOIAS', invoice: '71821', ctrc: 'EBN001427-3', cte: '12345',
  emissionDate: '2026-11-14', dueDate: '2026-11-25', city: 'GAMA (BRASILIA)', uf: 'DF',
  amountCents: 9373, transportWeight: 210, realWeight: null, transportMerchandiseCents: null,
  refs: [ref], notes: [{ ...ref, weight: 210, valueCents: 173700, source: 'santri' }],
  historicalKind: null, historicalValidation: null, historicalFormulas: {}, extras: {},
  source: { filename: 'SSW', sheet: 'SSW', row: 1 }, issues: [], profile: 'MAIOR', variant: null,
  manualExpectedCents: 9373, manualExpectedJustification: 'Tarifa contratada conferida',
};
const matches = (filter: Filters) => filterDocuments([document], filter).length;
for (const filter of [
  { carrier: 'EXPRESSO_GOIAS' }, { invoice: '71821' }, { search: '113031' }, { search: 'EBN001427' },
  { search: '12345' }, { destination: 'brasilia' }, { destination: 'df' },
  { status: 'CONFORME_REFERENCIA' }, { kind: 'Frete peso' },
  { dateType: 'emissionDate', start: '2026-11-14', end: '2026-11-14' },
  { dateType: 'noteDate', start: '2026-11-13', end: '2026-11-13' },
  { dateType: 'dueDate', start: '2026-11-25', end: '2026-11-25' },
] as Filters[]) assert.equal(matches(filter), 1, JSON.stringify(filter));
for (const filter of [
  { carrier: 'ACCERT' }, { invoice: '999' }, { search: '444' }, { destination: 'GO' },
  { status: 'DIVERGENTE' }, { kind: 'Frete valor' },
  { dateType: 'emissionDate', start: '2026-11-13', end: '2026-11-13' },
  { dateType: 'noteDate', start: '2026-11-14', end: '2026-11-14' },
  { dateType: 'dueDate', start: '2026-11-14', end: '2026-11-14' },
] as Filters[]) assert.equal(matches(filter), 0, JSON.stringify(filter));
console.log('Filtros de transportadora, fatura, busca, destino, situação, tipo e três datas OK');
