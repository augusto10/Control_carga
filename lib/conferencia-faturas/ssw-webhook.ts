import { createHash } from 'crypto';
import { z } from 'zod';
import { evaluateDocument } from './calculate';
import type { Carrier, FreightDocument, ImportPreview } from './types';

const valueSchema = z.union([z.string(), z.number()]);
const noteSchema = z.object({
  serieNF: valueSchema.optional(),
  numeroNF: valueSchema.optional(),
  chaveNF: valueSchema.optional(),
}).passthrough();
const ctrcSchema = z.object({
  ctrcSerie: valueSchema.optional(),
  serie: valueSchema.optional(),
  ctrcNumero: valueSchema.optional(),
  numero: valueSchema.optional(),
  ctrcSerieCte: valueSchema.optional(),
  serieCte: valueSchema.optional(),
  ctrcNumeroCte: valueSchema.optional(),
  numeroCte: valueSchema.optional(),
  ctrcChaveCte: valueSchema.optional(),
  chaveCte: valueSchema.optional(),
  ctrcValorFrete: valueSchema.optional(),
  valorFrete: valueSchema.optional(),
  ctrcTipoDocumento: z.string().optional(),
  tipoDocumento: z.string().optional(),
  notasFiscais: z.array(noteSchema).optional(),
}).passthrough();
const invoiceSchema = z.object({
  numeroDaFatura: valueSchema,
  cnpjSacado: valueSchema,
  dataEmissaoDaFatura: valueSchema,
  dataVencimento: valueSchema.optional(),
  valorTotalDosCtrcDaFatura: valueSchema.optional(),
  valorTotaldosCtrcDaFatura: valueSchema.optional(),
  ctrc: z.array(ctrcSchema).min(1).max(5000),
}).passthrough();
const payloadSchema = z.object({ DetalheFatura: z.array(invoiceSchema).min(1).max(100) }).passthrough();

export class SswWebhookError extends Error {
  constructor(public status: number, public code: string, message: string, public invoiceNumber = '') {
    super(message);
  }
}

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

function requiredText(value: unknown, label: string): string {
  const result = text(value);
  if (!result) throw new SswWebhookError(422, 'invalid_ssw_invoice', `Campo ${label} ausente.`);
  return result;
}

function invoiceNumber(value: unknown): string {
  const result = requiredText(value, 'numeroDaFatura');
  if (!/^\d{1,20}$/.test(result)) throw new SswWebhookError(422, 'invalid_ssw_invoice', 'Número de fatura inválido.', result);
  return result;
}

function isoDate(value: unknown, label: string, optional = false): string | null {
  const raw = text(value);
  if (!raw && optional) return null;
  const match = raw.match(/^(\d{4})(\d{2})(\d{2})$/) || raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new SswWebhookError(422, 'invalid_ssw_invoice', `Data ${label} inválida.`);
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new SswWebhookError(422, 'invalid_ssw_invoice', `Data ${label} inválida.`);
  }
  return date;
}

function amountCents(value: unknown, label: string, invoice: string): number {
  const raw = text(value);
  let normalized = raw;
  if (raw.includes(',')) {
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(raw)) {
      throw new SswWebhookError(422, 'invalid_ssw_invoice', `Valor ${label} inválido.`, invoice);
    }
    normalized = raw.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
    normalized = raw.replace(/\./g, '');
  } else if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
    throw new SswWebhookError(422, 'invalid_ssw_invoice', `Valor ${label} inválido.`, invoice);
  }
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0 || amount * 100 > Number.MAX_SAFE_INTEGER) {
    throw new SswWebhookError(422, 'invalid_ssw_invoice', `Valor ${label} inválido.`, invoice);
  }
  return Math.round(amount * 100);
}

function cnpj(value: unknown, label: string, invoice: string): string {
  const result = text(value).replace(/\D/g, '');
  if (!/^\d{14}$/.test(result)) throw new SswWebhookError(422, 'invalid_ssw_invoice', `CNPJ ${label} inválido.`, invoice);
  return result;
}

function field(primary: unknown, fallback: unknown): unknown {
  return primary === undefined || primary === null || primary === '' ? fallback : primary;
}

function buildDocument(carrier: Carrier, invoice: z.infer<typeof invoiceSchema>, row: z.infer<typeof ctrcSchema>, rowIndex: number, dueDate: string | null, invoiceEmissionDate: string, payer: string): FreightDocument {
  const number = invoiceNumber(invoice.numeroDaFatura);
  const ctrcSeries = requiredText(field(row.ctrcSerie, row.serie), 'ctrcSerie');
  const ctrcNumber = requiredText(field(row.ctrcNumero, row.numero), 'ctrcNumero');
  if (!/^[A-Z0-9-]{1,10}$/i.test(ctrcSeries) || !/^\d{1,20}$/.test(ctrcNumber)) {
    throw new SswWebhookError(422, 'invalid_ssw_invoice', 'Identificação do CTRC inválida.', number);
  }
  const ctrc = `${ctrcSeries}-${ctrcNumber}`;
  const freightCents = amountCents(field(row.ctrcValorFrete, row.valorFrete), 'ctrcValorFrete', number);
  const cteSeries = text(field(row.ctrcSerieCte, row.serieCte));
  const cteNumber = text(field(row.ctrcNumeroCte, row.numeroCte));
  const cteKey = text(field(row.ctrcChaveCte, row.chaveCte));
  const cte = cteKey || [cteSeries, cteNumber].filter(Boolean).join('-');
  const refs = (row.notasFiscais || []).map(note => {
    const rawNumber = requiredText(note.numeroNF, 'numeroNF');
    if (!/^\d{1,12}$/.test(rawNumber)) throw new SswWebhookError(422, 'invalid_ssw_invoice', 'Número de NF inválido.', number);
    const rawKey = text(note.chaveNF);
    if (rawKey && !/^\d{44}$/.test(rawKey)) throw new SswWebhookError(422, 'invalid_ssw_invoice', 'Chave de NF-e inválida.', number);
    const series = text(note.serieNF);
    if (series && !/^\d{1,3}$/.test(series)) throw new SswWebhookError(422, 'invalid_ssw_invoice', 'Série de NF inválida.', number);
    return { number: rawNumber.replace(/^0+(?=\d)/, ''), series: series || null, issuer: null, key: rawKey || null };
  });
  const document: FreightDocument = {
    id: `${carrier}|${number}|${ctrc}`, carrier, invoice: number, ctrc, cte,
    emissionDate: null, dueDate, city: '', uf: '', amountCents: freightCents,
    transportWeight: null, realWeight: null, transportMerchandiseCents: null, refs, notes: [],
    historicalKind: text(field(row.ctrcTipoDocumento, row.tipoDocumento)) || null,
    historicalValidation: null, historicalFormulas: {}, extras: {},
    source: { filename: `SSW-${carrier}-${number}.json`, sheet: 'SSW2658', row: rowIndex + 1, origin: 'ssw', invoiceEmissionDate, payer },
    issues: ['O WebService SSW não informa a emissão do CTRC, o peso, a cidade nem a UF; complete os dados disponíveis na revisão.'],
    profile: null, variant: null,
  };
  document.evaluation = evaluateDocument(document);
  return document;
}

export function parseSswIssuedInvoices(carrier: Carrier, body: unknown): { invoice: string; preview: ImportPreview }[] {
  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) throw new SswWebhookError(422, 'invalid_ssw_payload', 'O corpo recebido não corresponde ao formato de faturas emitidas SSW.');

  const seenInvoices = new Set<string>();
  return parsed.data.DetalheFatura.map(detail => {
    const number = invoiceNumber(detail.numeroDaFatura);
    if (seenInvoices.has(number)) throw new SswWebhookError(422, 'duplicate_ssw_invoice', 'A mesma fatura foi enviada mais de uma vez.', number);
    seenInvoices.add(number);

    const payer = cnpj(detail.cnpjSacado, 'do sacado', number);
    const emissionDate = isoDate(detail.dataEmissaoDaFatura, 'de emissão', false)!;
    const dueDate = isoDate(detail.dataVencimento, 'de vencimento', true);
    const declaredTotal = field(detail.valorTotalDosCtrcDaFatura, detail.valorTotaldosCtrcDaFatura);
    if (declaredTotal === undefined || declaredTotal === null || declaredTotal === '') {
      throw new SswWebhookError(422, 'invalid_ssw_invoice', 'Valor total dos CTRCs ausente.', number);
    }
    const documents = detail.ctrc.map((row, index) => buildDocument(carrier, detail, row, index, dueDate, emissionDate, payer));
    const actualTotal = documents.reduce((sum, document) => sum + document.amountCents, 0);
    if (actualTotal !== amountCents(declaredTotal, 'valorTotalDosCtrcDaFatura', number)) {
      throw new SswWebhookError(422, 'ssw_invoice_total_mismatch', 'A soma dos CTRCs difere do total informado pelo SSW.', number);
    }
    const hash = createHash('sha256').update(JSON.stringify(documents)).digest('hex');
    return { invoice: number, preview: { filename: `SSW-${carrier}-${number}.json`, hash, documents, warnings: [] } };
  });
}
