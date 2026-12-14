import { evaluateDocument } from './calculate';
import { currentIssues } from './review';
import type { Filters, FreightDocument } from './types';
import { CARRIER_LABELS } from './types';
import type { NoteSnapshot } from './types';
import { normalizeSantriNote, matchSantriNote } from './santri';
export function normalize(value: unknown): string { return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase(); }
import { resolveDestinationUf } from './destination';
export { resolveDestinationUf } from './destination';
export function attachErpNotesToFreightDocuments(documents: FreightDocument[], erpNotes: Record<string, unknown>[]) {
  const byNumber = new Map<string, Record<string, unknown>[]>();
  for (const raw of erpNotes) {
    const number = String(raw.NUMERO_NOTA ?? raw.numero ?? '').replace(/^0+(?=\d)/, '');
    if (!number) continue;
    byNumber.set(number, [...(byNumber.get(number) || []), raw]);
  }
  return documents.map(document => {
    const matches = new Map<string, NoteSnapshot>();
    for (const ref of document.refs) {
      const number = ref.number.replace(/^0+(?=\d)/, '');
      let candidates = byNumber.get(number) || [];
      if (ref.date) candidates = candidates.filter(note => {
        const raw = String(note.DATA_EMISSAO ?? note.dataEmissao ?? '');
        const date = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : raw;
        return date === ref.date;
      });
      const eligible = candidates.filter(note => {
        const series = String(note.SERIE_NOTA ?? note.serie ?? '').replace(/^0+(?=\d)/, '');
        const issuerInfo = note.emitente as Record<string, unknown> | undefined;
        const issuer = String(note.CNPJ_CPF ?? note.CNPJ_EMITENTE ?? issuerInfo?.cnpj ?? '').replace(/\D/g, '').padStart(14, '0');
        return (!ref.series || series === ref.series.replace(/^0+(?=\d)/, '')) && (!ref.issuer || issuer === ref.issuer);
      });
      const unique = new Map(eligible.map(raw => [String(raw.NOTA_FISCAL_ID ?? JSON.stringify(raw)), raw]));
      if (!unique.size) continue;
      const identified = new Map(Array.from(unique.values()).map(raw => {
        const snapshot = normalizeSantriNote(raw);
        return [`${snapshot.number}|${snapshot.series}|${snapshot.issuer}|${snapshot.date}`, snapshot] as const;
      }));
      if (identified.size !== 1) continue;
      const snapshot = identified.values().next().value as NoteSnapshot;
      if (snapshot.number === number && snapshot.weight !== null && snapshot.valueCents !== null) matches.set(`${snapshot.number}|${snapshot.series}|${snapshot.issuer}`, snapshot);
    }
    const uf = resolveDestinationUf(document.city, document.uf);
    const attached = matches.size ? { ...document, uf, notes: Array.from(matches.values()) } : uf !== document.uf ? { ...document, uf } : document;
    if (!matches.size) return { ...attached, issues: currentIssues(attached) };
    const refreshed = { ...attached, consultation: { status: 'ok' as const, at: new Date().toISOString() },
      issues: attached.issues.filter(issue => !issue.startsWith('Vínculo ambíguo')) };
    return { ...refreshed, issues: currentIssues(refreshed), evaluation: evaluateDocument(refreshed) };
  });
}
export function filterDocuments(documents: FreightDocument[], f: Filters = {}): FreightDocument[] {
  return documents.filter(d => {
    const dates = f.dateType === 'noteDate'
      ? [...d.notes.map(note => note.date), ...d.refs.map(ref => ref.date)].filter((value): value is string => !!value)
      : [f.dateType === 'dueDate' ? d.dueDate : d.emissionDate].filter((value): value is string => !!value);
    if ((f.start || f.end) && !dates.some(date => (!f.start || date >= f.start) && (!f.end || date <= f.end))) return false;
    const evaluation = evaluateDocument(d);
    return (!f.carrier || d.carrier === f.carrier)
      && (!f.invoice || normalize(d.invoice).includes(normalize(f.invoice)))
      && (!f.search || normalize([d.ctrc, d.cte, ...d.refs.map(ref => ref.number), ...d.notes.map(note => note.number)].join(' ')).includes(normalize(f.search)))
      && (!f.destination || (['GO', 'DF'].includes(f.destination.toUpperCase()) ? d.uf.toUpperCase() === f.destination.toUpperCase() : normalize(`${d.city} ${d.uf}`).includes(normalize(f.destination))))
      && (!f.status || evaluation.status === f.status)
      && (!f.kind || evaluation.kind === f.kind || d.historicalKind === f.kind);
  });
}
export function summarize(documents: FreightDocument[]) {
  const summary = { count: documents.length, chargedCents: 0, expectedCents: 0, differenceCents: 0, calculable: 0, divergent: 0, pending: 0,
    invoices: [] as { invoice: string; carrier: string; dueDates: string[]; count: number; chargedCents: number; expectedCents: number; differenceCents: number; calculable: number }[] };
  const invoices = new Map<string, typeof summary.invoices[number]>();
  for (const d of documents) {
    const e = d.evaluation || evaluateDocument(d), key = `${d.carrier}|${d.invoice}`;
    const invoice = invoices.get(key) || { invoice: d.invoice, carrier: d.carrier, dueDates: [] as string[], count: 0, chargedCents: 0, expectedCents: 0, differenceCents: 0, calculable: 0 };
    if (d.dueDate && !invoice.dueDates.includes(d.dueDate)) invoice.dueDates.push(d.dueDate);
    summary.chargedCents += d.amountCents; invoice.chargedCents += d.amountCents; invoice.count++;
    if (e.expectedCents !== null) { summary.calculable++; invoice.calculable++; summary.expectedCents += e.expectedCents; invoice.expectedCents += e.expectedCents; summary.differenceCents += e.differenceCents!; invoice.differenceCents += e.differenceCents!; }
    if (e.status === 'DIVERGENTE') summary.divergent++;
    else if (e.status !== 'CONFORME_REFERENCIA') summary.pending++;
    invoices.set(key, invoice);
  }
  summary.invoices = Array.from(invoices.values()).map(invoice => ({ ...invoice, dueDates: invoice.dueDates.sort() })); return summary;
}
export function chartData(documents: FreightDocument[]) {
  function group(key: (d: FreightDocument) => string, amount: boolean) {
    const values = new Map<string, number>();
    for (const d of documents) { const label = key(d); values.set(label, (values.get(label) || 0) + (amount ? d.amountCents : 1)); }
    return Array.from(values, ([label, value]) => ({ label, value })).sort((a, b) => a.label.localeCompare(b.label));
  }
  const summary = summarize(documents);
  const differences = Array.from(new Set(documents.map(d => d.carrier))).map(carrier => {
    const invoices = summary.invoices.filter(i => i.carrier === carrier), calculable = invoices.reduce((s, i) => s + i.calculable, 0), count = invoices.reduce((s, i) => s + i.count, 0);
    return { label: `${CARRIER_LABELS[carrier]} (${calculable}/${count} calculáveis)`, value: invoices.reduce((s, i) => s + i.differenceCents, 0) };
  });
  const kindCarrier = new Map<string, { kind: string; carrier: string; count: number; amountCents: number }>();
  for (const d of documents) {
    const kind = d.evaluation?.kind || 'Não classificado', carrier = CARRIER_LABELS[d.carrier], id = `${kind}|${carrier}`;
    const item = kindCarrier.get(id) || { kind, carrier, count: 0, amountCents: 0 };
    item.count++; item.amountCents += d.amountCents; kindCarrier.set(id, item);
  }
  return { carriers: group(d => CARRIER_LABELS[d.carrier], true), months: group(d => d.emissionDate?.slice(0, 7) || 'Sem data', true), kinds: group(d => d.evaluation?.kind || 'Não classificado', false), kindCarrier: [...kindCarrier.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.carrier.localeCompare(b.carrier)), differences };
}
