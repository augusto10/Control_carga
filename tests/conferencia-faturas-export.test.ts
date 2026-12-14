import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
let exportsModule: any = {};
try { exportsModule = require('../lib/conferencia-faturas/export'); } catch (e: any) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
assert.equal(typeof exportsModule.buildExcel, 'function', 'relatórios da conferência devem existir');
async function main() {
  const d: any = { id: 'x', carrier: 'ACCERT', invoice: '=HYPERLINK("x")', ctrc: 'BSB1', cte: '1', refs: [{ number: '123' }], notes: [], amountCents: 5108, transportWeight: 10, city: 'Brasília', uf: 'DF', emissionDate: '2026-04-01', dueDate: null, issues: [], profile: null, extras: {}, historicalKind: null, evaluation: { status: 'PENDENTE_REGRA', kind: 'Não classificado', expectedCents: null, differenceCents: null, storeWeight: null, weightDifference: null, reasons: ['Selecionar regra'], reference: 'Planilha' } };
  const buffer = await exportsModule.buildExcel([d], {});
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets.Documentos;
  assert.equal(sheet.A2.f, undefined, 'fatura não pode virar fórmula executável');
  assert.ok(String(sheet.A2.v).startsWith("'="));
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as any[][];
  assert.equal(rows[1][8], 51.08);
  assert.equal(rows[1][9], undefined, 'valor esperado ausente não deve virar zero');
  assert.ok(wb.Sheets['Memoria de calculo'], 'relatório de contestação deve incluir memória e origem');
  const pdf = await exportsModule.buildPdf([d], {});
  assert.equal(Buffer.from(pdf).subarray(0, 4).toString(), '%PDF');
  const { evaluateDocument } = require('../lib/conferencia-faturas/calculate');
  assert.equal(evaluateDocument({ ...d, consultation: { status: 'not_found' } }).status, 'NOTA_NAO_ENCONTRADA');
  console.log('Relatórios: Excel sem fórmulas injetadas, ausência preservada e PDF válido OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
