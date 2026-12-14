import { evaluateDocument } from './calculate';
import { summarize } from './report';
import { CARRIER_LABELS, STATUS_LABELS } from './types';
import type { Filters, FreightDocument } from './types';
function safe(value: string): string { return /^[=+\-@\t\r]/.test(value) ? "'" + value : value; }
export async function buildExcel(documents: FreightDocument[], filters: Filters): Promise<Uint8Array> {
  const XLSX = await import('xlsx'), summary = summarize(documents);
  const rows: (string | number | null)[][] = [['Fatura', 'Transportadora', 'CTRC', 'CT-e', 'Notas', 'Destino', 'Peso SSW', 'Peso loja', 'Cobrado R$', 'Referência R$', 'Diferença R$', 'Tipo', 'Situação', 'Emissão transporte', 'Vencimento', 'Regra selecionada', 'Observações']];
  for (const d of documents) {
    const e = d.evaluation || evaluateDocument(d);
    rows.push([safe(d.invoice), CARRIER_LABELS[d.carrier], safe(d.ctrc), safe(d.cte), safe(d.refs.map(n => n.number).join(', ')), safe(`${d.city}/${d.uf}`), d.transportWeight, e.storeWeight,
      d.amountCents / 100, e.expectedCents === null ? null : e.expectedCents / 100, e.differenceCents === null ? null : e.differenceCents / 100,
      safe(e.kind), STATUS_LABELS[e.status], d.emissionDate, d.dueDate, d.profile || 'Não selecionada', safe([...d.issues, ...e.reasons].join('; '))]);
  }
  const wb = XLSX.utils.book_new(), sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = rows[0].map((_, i) => ({ wch: [0, 4, 5, 16].includes(i) ? 35 : 20 })); sheet['!autofilter'] = { ref: `A1:Q${rows.length}` };
  XLSX.utils.book_append_sheet(wb, sheet, 'Documentos');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Conferência de faturas — referência da planilha Q1 Abril'], ['Gerado em', new Date().toISOString()], ['Filtros', safe(JSON.stringify(filters))],
    ['Documentos', summary.count], ['Total cobrado R$', summary.chargedCents / 100], ['Cobertura de cálculo', `${summary.calculable}/${summary.count}`],
    ['Referência calculável R$', summary.expectedCents / 100], ['Diferença nos documentos calculáveis R$', summary.differenceCents / 100],
    ['Critério', 'Referências operacionais sem vigência contratual comprovada. Diferença estimada não é crédito confirmado.'],
    [], ['Fatura', 'Transportadora', 'Documentos', 'Cobrado R$', 'Referência R$', 'Diferença R$', 'Calculáveis'],
    ...summary.invoices.map(i => [safe(i.invoice), i.carrier, i.count, i.chargedCents / 100, i.expectedCents / 100, i.differenceCents / 100, i.calculable]),
  ]), 'Resumo');
  const evidence = documents.map(d => { const e = d.evaluation || evaluateDocument(d); return [safe(d.invoice), safe(d.ctrc),
    safe(JSON.stringify(e.candidates || {})), safe(e.formula || ''), d.transportMerchandiseCents === null || d.transportMerchandiseCents === undefined ? null : d.transportMerchandiseCents / 100,
    e.merchandiseCents === null || e.merchandiseCents === undefined ? null : e.merchandiseCents / 100,
    safe(JSON.stringify(d.extras)), safe(JSON.stringify(d.source || {})), safe(JSON.stringify(d.notes)), safe(JSON.stringify(d.historicalFormulas || {})), safe(e.reference)]; });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Fatura', 'CTRC', 'Candidatos em centavos', 'Fórmula de referência', 'Mercadoria SSW R$', 'Mercadoria loja R$', 'Adicionais em centavos', 'Origem', 'Notas e snapshots', 'Fórmulas históricas', 'Referência'], ...evidence]), 'Memoria de calculo');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}
export async function buildPdf(documents: FreightDocument[], filters: Filters): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib'), pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const summary = summarize(documents), money = (v: number | null) => v === null ? '-' : (v / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
  const latin = (s: string) => s.replace(/[^\x20-\xFF]/g, ' ');
  let page = pdf.addPage([842, 595]), y = 555;
  function line(value: string, strong = false, size = 9) {
    const font = strong ? bold : regular, words = latin(value).split(/\s+/); let current = '';
    const draw = () => { if (y < 35) { page = pdf.addPage([842, 595]); y = 555; } page.drawText(current, { x: 30, y, size, font, color: rgb(0.12, 0.16, 0.2) }); y -= size + 6; current = ''; };
    for (const word of words) {
      if (current && font.widthOfTextAtSize(current + ' ' + word, size) > 780) draw();
      if (font.widthOfTextAtSize(word, size) > 780) { for (const character of word) { if (font.widthOfTextAtSize(current + character, size) > 780) draw(); current += character; } }
      else current += (current ? ' ' : '') + word;
    }
    if (current) draw();
  }
  line('Conferência de faturas', true, 18);
  line(`Gerado: ${new Date().toISOString()} | Filtros: ${JSON.stringify(filters)}`);
  line(`Documentos: ${summary.count} | Cobrado: R$ ${money(summary.chargedCents)} | Cobertura: ${summary.calculable}/${summary.count}`, true);
  line(`Referência calculável: R$ ${money(summary.expectedCents)} | Diferença calculável: R$ ${money(summary.differenceCents)}`);
  line('Referência: planilha Q1 Abril, sem vigência contratual comprovada. Diferença estimada não é crédito confirmado.');
  for (const d of documents) {
    const e = d.evaluation || evaluateDocument(d);
    line(`${d.invoice} | ${CARRIER_LABELS[d.carrier]} | ${d.ctrc} | NF ${d.refs.map(n => n.number).join(', ')}`, true);
    line(`Cobrado ${money(d.amountCents)} | Referência ${money(e.expectedCents)} | Diferença ${money(e.differenceCents)} | ${e.kind} | ${STATUS_LABELS[e.status]}`);
    line(`${d.city}/${d.uf} | Peso SSW ${d.transportWeight ?? '-'} kg | Peso loja ${e.storeWeight ?? '-'} kg | ${e.reasons.join('; ')}`, false, 8);
    line(`Candidatos (centavos): ${JSON.stringify(e.candidates || {})} | Fórmula: ${e.formula || 'Pendente de regra'}`, false, 8);
    line(`Mercadoria SSW: ${money(d.transportMerchandiseCents ?? null)} | Mercadoria loja: ${money(e.merchandiseCents ?? null)} | Adicionais (centavos): ${JSON.stringify(d.extras)}`, false, 8);
    line(`Origem: ${JSON.stringify(d.source || {})} | Notas: ${d.notes.map(n => `${n.number}/${n.series}, ${n.source}, peso ${n.weight}, valor ${money(n.valueCents)}`).join('; ')}`, false, 8);
  }
  return pdf.save();
}
