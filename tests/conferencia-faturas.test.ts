import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as XLSX from 'xlsx';

let feature: any = {};
try { feature = require('../lib/conferencia-faturas/import'); } catch (error: any) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
assert.equal(typeof feature.parseWorkbook, 'function', 'a importação de faturas deve existir');
const { parseWorkbook, combineImportPreviews } = feature;
const { evaluateDocument } = require('../lib/conferencia-faturas/calculate');
const { filterDocuments, summarize } = require('../lib/conferencia-faturas/report');
const { chartData } = require('../lib/conferencia-faturas/report');

const csv = Buffer.from('FATURA;CTRC;CT-E;EMISSAO;NF;PESO;FRETE;CIDADE;UF\n001357478;BSB309962-8;004 000300001;12/11/2026;00110358;"31,480";"55,15";BRASILIA;DF\n001357478;BSB309963-6;004 000300002;12/11/2026;00110359;"31.480";"1.234,56";BRASILIA;DF', 'utf8');
const csvPreview = parseWorkbook(csv, 'faturas.csv', 'ACCERT');
assert.equal(csvPreview.documents[0].amountCents, 5515, 'CSV SSW com vírgula decimal não pode multiplicar frete por 100');
assert.equal(csvPreview.documents[0].transportWeight, 31.48);
assert.equal(csvPreview.documents[1].transportWeight, 31.48, 'peso com ponto decimal não pode virar milhares de kg');
assert.equal(csvPreview.documents[1].amountCents, 123456);
assert.equal(csvPreview.documents[0].invoice, '001357478', 'identificadores no CSV devem preservar zeros iniciais');

const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
  ['CTRC','CT-E','EMISSAO','REMETENTE','CIDADE','NF','PESO','FRETE'],
  ['BSB000001-1','001 123',46113,'LOJA','BRASILIA',123,100,51.08],
  [null,null,null,null,null,'TOTAL',null,51.08],
]), 'ACC_TESTE');
const parsed = parseWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'teste.xlsx', 'ACCERT');
assert.equal(parsed.documents.length, 1, 'rodapé não pode virar documento');
assert.equal(parsed.documents[0].amountCents, 5108);
const sswCsv = '\uFEFFFATURA;CTRC;CT-E;EMISSAO;NF;PESO;FRETE;CIDADE;UF\r\n1357478;BSB000001-1;004 000289506;01/09/2026;00109538;40,580;55,15;BRASILIA;DF';
const parsedCsv = parseWorkbook(Buffer.from(sswCsv), 'ssw-export.csv', 'ACCERT');
assert.equal(parsedCsv.documents[0].emissionDate, '2026-09-01', 'CSV de faturas SSW deve preservar datas dia/mês');
assert.equal(parsedCsv.documents[0].refs[0].number, '00109538', 'CSV deve preservar zeros à esquerda da NF');
assert.equal(parsedCsv.documents[0].transportWeight, 40.58);
assert.equal(parsedCsv.documents[0].amountCents, 5515);
const sswWeb = Buffer.from('Fatura:;0001361;;;;;;;;\r\nCTRC;CT-E;EMISSAO;REMETENTE;CIDADE;NF;PESO;FRETE;COD. ULTIMA OCORRENCIA;ULTIMA OCORRENCIA;DATA LIQUIDACAO\r\nBSB049579-4;004 000289506;01/09/2026;REMETENTE;BRASILIA;00109538;40,580;55,15;0;ENTREGUE;\r\n');
const parsedSswWeb = parseWorkbook(sswWeb, 'CSVssw0183ZNU.sswweb');
assert.equal(parsedSswWeb.documents.length, 1, 'SSWWEB deve ignorar a linha inicial de metadados');
assert.equal(parsedSswWeb.documents[0].carrier, 'ZANUELLO', 'transportadora deve ser identificada pelo nome de exportação');
assert.equal(parsedSswWeb.documents[0].invoice, '0001361', 'número da fatura no metadado deve preservar zeros iniciais');
assert.equal(parsedSswWeb.documents[0].refs[0].number, '00109538');
assert.equal(parsedSswWeb.documents[0].amountCents, 5515);
const parsedSswWebOther = parseWorkbook(Buffer.from(sswWeb.toString().replace('0001361', '0061139').replace('BSB049579-4', 'BNN053126-0')), 'CSVssw0183EGO.sswweb');
const batchPreview = combineImportPreviews([parsedSswWeb, parsedSswWebOther]);
assert.equal(batchPreview.documents.length, 2, 'prévia em lote deve combinar documentos de arquivos distintos');
assert.equal(combineImportPreviews([parsedSswWebOther, parsedSswWeb]).hash, batchPreview.hash, 'hash do lote deve ser independente da ordem dos arquivos');
assert.throws(() => combineImportPreviews([parsedSswWeb, parsedSswWeb]), /aparece em mais de um arquivo/i);
const original = 'C:/Users/SuporteEsplendor/Downloads/Conferencia de Faturas - Q1 Abril.xls';
if (existsSync(original)) {
  const real = parseWorkbook(require('node:fs').readFileSync(original), 'Conferencia de Faturas - Q1 Abril.xls');
  assert.equal(real.documents.length, 296);
  assert.equal(real.documents.reduce((sum: number, d: any) => sum + d.amountCents, 0), 2274145);
  assert.deepEqual(Object.fromEntries(summarize(real.documents).invoices.map((i: any) => [i.invoice, i.chargedCents])), {
    ACC1315336: 813633, ACC1315518: 404602, ACC1315537: 5252, EGO53552: 899517, DTF0050: 151141,
  });
  assert.equal(real.documents.filter((d: any) => d.historicalValidation?.toUpperCase() === 'NOK').length, 6);
  assert.equal(real.documents.find((d: any) => d.ctrc === 'BSB293631-3').notes[0].weight, 31.48);
  assert.equal(real.documents.find((d: any) => d.ctrc === 'BSB293631-3').notes[0].valueCents, 74258);
  assert.equal(real.documents.find((d: any) => d.ctrc === 'PLA000572-0').transportMerchandiseCents, 92366, 'valor SSW deve ser preservado separadamente');
  assert.ok(real.warnings.some((s: string) => /1.250|1250/.test(s)));
}
const doc = { ...parsed.documents[0], uf: 'DF', notes: [{ number: '123', series: '1', issuer: '28867081000140', key: null, date: '2026-04-01', weight: 10, valueCents: 10000, source: 'planilha' }], refs: [{ number: '123', series: '1', issuer: '28867081000140', key: null }], transportWeight: 10, historicalKind: null, historicalValidation: null };
let evaluated = evaluateDocument(doc);
assert.equal(evaluated.candidates.minimum[0], 4865, 'mínimo não pode copiar os 5108 cobrados');
assert.equal(evaluated.expectedCents, 4865, 'sem regra explícita, usar a comparação automática existente');
evaluated = evaluateDocument({ ...doc, profile: 'MAIOR', amountCents: 5108 });
assert.equal(evaluated.expectedCents, 4865);
assert.equal(evaluated.differenceCents, 243);
assert.equal(evaluated.status, 'DIVERGENTE');
assert.equal(evaluateDocument({ ...doc, profile: 'MAIOR', amountCents: 4866 }).status, 'CONFORME_REFERENCIA');
assert.equal(evaluateDocument({ ...doc, profile: 'MAIOR', amountCents: 4865, transportMerchandiseCents: 20000 }).status, 'CONFORME_REFERENCIA', 'a situação representa o valor do frete; diferença na mercadoria permanece informativa');
const erpCompared = evaluateDocument({ ...doc, profile: null, amountCents: 5108, transportWeight: 10, notes: [{ ...doc.notes[0], source: 'santri', weight: 10, valueCents: 10000 }], refs: [{ ...doc.refs[0] }] });
assert.equal(erpCompared.expectedCents, 4865, 'a comparação automática deve usar a maior referência disponível');
assert.equal(erpCompared.kind, 'Frete mínimo');
assert.equal(erpCompared.differenceCents, 243);
assert.equal(evaluateDocument({ ...doc, carrier: 'ZANUELLO', profile: 'MAIOR' }).expectedCents, 4865);
assert.equal(evaluateDocument({ ...doc, carrier: 'EXPRESSO_GOIAS', profile: 'MAIOR' }).expectedCents, 4888);
assert.equal(evaluateDocument({ ...doc, notes: [], profile: 'MAIOR' }).expectedCents, null);
assert.equal(evaluateDocument({ ...doc, profile: 'MAIOR', transportWeight: 40 }).status, 'DIVERGENTE');
assert.equal(evaluateDocument({ ...doc, historicalKind: 'FRETE TDE', profile: 'MAIOR' }).expectedCents, null);
const grouped = { ...doc, profile: 'MAIOR', notes: [doc.notes[0], { ...doc.notes[0], number: '124', weight: 100, valueCents: 50000 }], refs: [...doc.refs, { ...doc.refs[0], number: '124' }], transportWeight: 110 };
assert.equal(evaluateDocument(grouped).storeWeight, 110);
const entries = [{ ...doc, evaluation: evaluateDocument(doc) }, { ...doc, id: 'outro', invoice: 'OUTRA', emissionDate: '2026-05-01', amountCents: 4865, profile: 'MAIOR', evaluation: evaluateDocument({ ...doc, amountCents: 4865, profile: 'MAIOR' }) }];
assert.equal(filterDocuments(entries, { start: '2026-04-01', end: '2026-04-30', dateType: 'emissionDate' }).length, 1);
assert.equal(filterDocuments(entries, { search: '123', carrier: 'ACCERT' }).length, 2);
const summary = summarize(entries);
assert.equal(summary.count, 2);
assert.equal(summary.calculable, 2);
assert.equal(summary.chargedCents, 9973);
assert.equal(summary.expectedCents, 9730);
assert.equal(summary.differenceCents, 243, 'incluir documentos com referência automática');
assert.equal(chartData(entries).differences.reduce((sum: number, item: { value: number }) => sum + item.value, 0), 243);
const partial = [entries[0], { ...entries[1], notes: [], evaluation: evaluateDocument({ ...entries[1], notes: [] }) }];
assert.equal(summarize(partial).calculable, 1);
assert.equal(summarize(partial).differenceCents, 243, 'cobertura parcial deve excluir documentos sem referência');
assert.equal(evaluateDocument({ ...doc, profile: 'MAIOR', refs: [{ ...doc.refs[0], issuer: null, series: null }], notes: [{ ...doc.notes[0], issuer: null, series: null }] }).expectedCents, null, 'identidade incompleta não pode aprovar frete');
assert.equal(evaluateDocument({ ...doc, profile: 'MAIOR', notes: [{ ...doc.notes[0], issuer: '12345678000100' }] }).expectedCents, null, 'notas de outro emitente não podem aprovar frete');
const incomplete = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(incomplete, XLSX.utils.aoa_to_sheet([['CTRC','FRETE'],['BSB0001-1',50]]), 'ACC1');
assert.throws(() => parseWorkbook(XLSX.write(incomplete, { type: 'buffer', bookType: 'xlsx' }), 'incompleto.xlsx'), /colunas.*NF.*PESO/i);
console.log('Conferência: importação real, tarifas, agrupamentos, filtros e cobertura parcial OK');
