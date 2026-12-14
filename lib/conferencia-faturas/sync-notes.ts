import { saveRevision } from './repository';
import { normalizeSantriNote, selectFreightNote } from './santri';
import { finishNoteJob } from './note-job';
import { apiExternaService } from '@/services/api-externa';
import type { FreightDocument, NoteRef, NoteSnapshot } from './types';
export async function synchronizeFreightNotes(documents: FreightDocument[], actorId: string) {
  const username = process.env.API_EXTERNA_USERNAME || '', password = process.env.API_EXTERNA_PASSWORD || '';
  if (!username || !password) throw new Error('Credenciais Santri ausentes');
  const deadline = Date.now() + 200000;
  const cache = new Map<string, Promise<NoteSnapshot[]>>();
  async function notesNear(date: string) {
    const start = new Date(date + 'T00:00:00Z');
    const from = new Date(start.getTime() - 14 * 86400000).toISOString().slice(0, 10);
    if (!cache.has(from)) cache.set(from, apiExternaService.listarNotasFiscaisPorPeriodo(from, date, username, password, 20000, deadline).then(rows => { if (!rows) throw new Error('ERP indisponivel'); return rows.map(normalizeSantriNote); }));
    return cache.get(from)!;
  }
  async function lookup(ref: NoteRef, date: string | null) {
    try {
      if (Date.now() + 21000 >= deadline) throw new Error('Tempo da consulta esgotado');
      if (ref.key || (ref.series && ref.issuer)) {
        try {
          const note = await apiExternaService.consultarNotaParaConferencia({ ...ref, date }, username, password);
          if (note) {
            const selected = selectFreightNote(ref, [normalizeSantriNote(note)]);
            if (selected.note) return { ...selected, error: false };
          }
        } catch { /* Try the period endpoint if the direct lookup is unavailable. */ }
      }
      if (!date) return { note: null, ambiguous: false, error: true };
      const selected = selectFreightNote(ref, await notesNear(date));
      return { ...selected, error: false };
    } catch { return { note: null, ambiguous: false, error: true }; }
  }
  const results = [];
  // No máximo duas consultas externas simultâneas; lotes pequenos permitem progresso e repetição.
  for (const d of documents) {
    const replies = [];
    if (!d.refs.length) replies.push({ note: null, ambiguous: false, error: true });
    for (let i = 0; i < d.refs.length; i += 2) replies.push(...await Promise.all(d.refs.slice(i, i + 2).map(ref => lookup(ref, ref.date || d.notes.find(n => n.number === ref.number && n.series === ref.series)?.date || d.emissionDate || null))));
    const error = replies.some(r => r.error), ambiguous = replies.some(r => r.ambiguous), missing = replies.some(r => !r.note && !r.error && !r.ambiguous);
    const notes = replies.flatMap(r => r.note ? [r.note] : []);
    await saveRevision(d.id, d.version!, actorId, 'CONSULTA_SANTRI', error ? 'Consulta indisponível; snapshots anteriores preservados.' : 'Atualização dos dados de referência pela Santri.', current => { const updated: FreightDocument = ({
      ...current, notes: error || ambiguous || missing ? current.notes : notes,
      refs: error || ambiguous || missing ? current.refs : current.refs.map((ref, i) => ({ ...ref, series: notes[i].series, issuer: notes[i].issuer, key: notes[i].key, date: notes[i].date })),
      consultation: { status: error || ambiguous ? 'error' : missing ? 'not_found' : 'ok', at: new Date().toISOString() },
      issues: [...current.issues.filter(s => !s.startsWith('Vínculo ambíguo')), ...(ambiguous ? ['Vínculo ambíguo: confira série, emitente e chave das notas; a resposta Santri não foi associada.'] : [])],
    }); return { ...updated, ...(current.noteJob ? { noteJob: finishNoteJob(updated) } : {}) }; });
    results.push({ id: d.id, status: error ? 'error' : ambiguous ? 'ambiguous' : missing ? 'not_found' : 'ok' });
  }
  return results;
}
