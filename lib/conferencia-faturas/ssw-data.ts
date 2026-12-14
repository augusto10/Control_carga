import { resolveDestinationUf } from './destination';
import { createHash } from 'crypto';
import { evaluateDocument } from './calculate';
import type { Carrier, FreightDocument, ImportPreview } from './types';

export interface SswInvoice { number: string; dueDate: string | null; amountCents: number; status: string }
export interface SswDetails { invoice: string; payer: string; dueDate: string; emissionDate: string; amount: string; rows: string[][] }
export function sswNumber(value: string): number {
  const text = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(text)) throw new Error('Valor inválido recebido do SSW.');
  const n = Number(text.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) throw new Error('Valor inválido recebido do SSW.');
  return n;
}
export function sswDate(value: string): string | null {
  if (!value.trim()) return null;
  const m = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/);
  if (!m) throw new Error('Data inválida recebida do SSW.');
  const iso = `${m[3].length === 2 ? '20' : ''}${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(iso + 'T00:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== iso) throw new Error('Data inválida recebida do SSW.');
  return iso;
}
export function parseInvoiceRows(rows: string[][]): SswInvoice[] {
  if (rows.length > 500) throw new Error('Mais de 500 faturas; reduza o período.');
  return rows.map(r => {
    if (!/^\d{1,20}$/.test(r[0] || '') || r.length < 13) throw new Error('Formato de faturas SSW não reconhecido.');
    return { number: r[0], dueDate: sswDate(r[3]), amountCents: Math.round(sswNumber(r[6]) * 100), status: r[11] };
  });
}
export function buildSswPreview(carrier: Carrier, detail: SswDetails): ImportPreview {
  if (!detail.rows.length || detail.rows.length > 5000) throw new Error('Quantidade de CTRCs inválida na fatura SSW.');
  const filename = `SSW-${carrier}-${detail.invoice}.json`, seen = new Set<string>();
  const documents: FreightDocument[] = detail.rows.map((r, i) => {
    if (r.length < 12 || !/^[A-Z0-9-]{3,30}$/i.test(r[0] || '') || seen.has(r[0])) throw new Error('CTRC inválido ou repetido na fatura SSW.');
    seen.add(r[0]);
    const refs = r[5].split(/[,;\s]+/).filter(Boolean).map(n => {
      if (!/^\d{1,12}$/.test(n)) throw new Error('Número de nota não reconhecido no SSW.');
      return { number: n.replace(/^0+(?=\d)/, ''), series: null, issuer: null, key: null };
    });
    const d: FreightDocument = { id: `${carrier}|${detail.invoice}|${r[0]}`, carrier, invoice: detail.invoice, ctrc: r[0],
      cte: /^0+$/.test(r[1]) ? '' : r[1], emissionDate: sswDate(r[2]), dueDate: sswDate(detail.dueDate), city: r[4], uf: resolveDestinationUf(r[4], ''),
      amountCents: Math.round(sswNumber(r[7]) * 100), transportWeight: sswNumber(r[6]), realWeight: null, transportMerchandiseCents: null,
      refs, notes: [], historicalKind: null, historicalValidation: null, historicalFormulas: {}, extras: {},
      source: { filename, sheet: 'SSW 104', row: i + 1, origin: 'ssw', invoiceEmissionDate: sswDate(detail.emissionDate), payer: detail.payer },
      issues: ['UF ausente: informe o destino na revisão.', 'Série e emitente da NF não informados pelo relatório SSW; complete o vínculo antes de comparar.'], profile: null, variant: null };
    d.evaluation = evaluateDocument(d); return d;
  });
  if (documents.reduce((n, d) => n + d.amountCents, 0) !== Math.round(sswNumber(detail.amount) * 100)) throw new Error('A soma dos CTRCs difere do valor de transportes da fatura. Nenhum documento foi importado.');
  const hash = createHash('sha256').update(JSON.stringify(documents)).digest('hex');
  return { filename, hash, documents, warnings: [] };
}
