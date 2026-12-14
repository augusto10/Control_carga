import type { NoteRef, NoteSnapshot } from './types';
import { matchesNote } from './identity';

export const SANTRI_SYNC_MAX_DOCUMENTS = 4;
export const SANTRI_SYNC_MAX_NOTES = 12;

export function isSantriNoteIdentifiable(ref: NoteRef) {
  return /^\d{1,12}$/.test(ref.number);
}

export function groupSantriSyncDocuments(documents: { id: string; noteCount: number; identifiableNoteCount: number }[]) {
  const groups: string[][] = [];
  const seen = new Set<string>();
  let current: string[] = [];
  let currentNotes = 0;
  let withoutReferences = 0;
  let overLimit = 0;
  let unverifiable = 0;

  for (const document of documents) {
    if (seen.has(document.id)) continue;
    seen.add(document.id);
    if (document.noteCount === 0) {
      withoutReferences++;
      continue;
    }
    if (document.noteCount > SANTRI_SYNC_MAX_NOTES) {
      overLimit++;
      continue;
    }
    if (document.identifiableNoteCount !== document.noteCount) {
      unverifiable++;
      continue;
    }
    if (current.length === SANTRI_SYNC_MAX_DOCUMENTS || currentNotes + document.noteCount > SANTRI_SYNC_MAX_NOTES) {
      groups.push(current);
      current = [];
      currentNotes = 0;
    }
    current.push(document.id);
    currentNotes += document.noteCount;
  }
  if (current.length) groups.push(current);

  return { groups, withoutReferences, overLimit, unverifiable };
}

function pick(raw: Record<string, any>, keys: string[]): unknown { return keys.map(k => raw[k]).find(v => v !== undefined && v !== null && v !== ''); }
function clean(v: unknown): string { return String(v ?? '').replace(/\D/g, ''); }
function numeric(v: unknown): number | null { if (v === undefined || v === null || v === '') return null; const n = Number(typeof v === 'string' ? v.replace(',', '.') : v); return Number.isFinite(n) && n >= 0 ? n : null; }
export function normalizeSantriNote(raw: Record<string, any>): NoteSnapshot {
  const row = raw.nota_fiscal || raw.notaFiscal || raw;
  const possibleKey = pick(row, ['chave', 'chaveNfe', 'CHAVE_NFE', 'CHAVE_ACESSO', 'IDENTIFICACAO_NFE']);
  const key = typeof possibleKey === 'string' && /^\d{44}$/.test(possibleKey.trim()) ? possibleKey.trim() : null;
  const total = numeric(pick(row, ['valor', 'valorTotal', 'VALOR_TOTAL_NOTA', 'VALOR_TOTAL', 'VALOR_NOTA', 'TOTAL_NOTA']));
  const rawDate = String(pick(row, ['dataEmissao', 'DATA_EMISSAO', 'data_emissao']) || '');
  const br = rawDate.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return { number: clean(pick(row, ['numero', 'NUMERO_NOTA', 'NUMERO', 'numero_nota'])).replace(/^0+(?=\d)/, ''),
    series: clean(pick(row, ['serie', 'SERIE', 'SERIE_NOTA'])) || (key ? String(Number(key.slice(22, 25))) : null),
    issuer: clean(row.emitente?.cnpj || row.EMITENTE?.CNPJ || pick(row, ['CNPJ_EMITENTE', 'cnpjEmitente'])) || key?.slice(6, 20) || null, key,
    date: br ? `${br[3]}-${br[2]}-${br[1]}` : /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : null,
    weight: numeric(pick(row, ['peso', 'pesoTotal', 'TOTAL_PESO', 'PESO_TOTAL', 'PESO_BRUTO', 'PESO'])), valueCents: total === null ? null : Math.round(total * 100), source: 'santri', consultedAt: new Date().toISOString() };
}
export function matchSantriNote(ref: NoteRef, note: NoteSnapshot): boolean {
  return matchesNote(ref, note);
}

export function selectFreightNote(ref: NoteRef, notes: NoteSnapshot[]) {
  const clean = (v: string) => v.replace(/^0+(?=\d)/, '');
  const matches = notes.filter(n => clean(n.number) === clean(ref.number)
    && (!ref.key || ref.key === n.key)
    && (!ref.series || clean(ref.series) === clean(n.series || ''))
    && (!ref.issuer || ref.issuer === n.issuer));
  return { note: matches.length === 1 ? matches[0] : null, ambiguous: matches.length > 1 };
}
