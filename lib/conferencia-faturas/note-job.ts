import { selectFreightNote } from './santri';
import { matchesNote } from './identity';
import type { FreightDocument } from './types';

export interface NoteJob {
  status: 'pending' | 'running' | 'done' | 'blocked';
  attempts: number;
  nextAt: string;
  lease?: string;
  message?: string;
}

export function needsFreightNotes(d: FreightDocument): boolean {
  return d.consultation?.status === 'error' || d.consultation?.status === 'not_found'
    || !d.refs.length || d.refs.some(ref => {
      const { note } = selectFreightNote(ref, d.notes);
      return !note || note.weight === null || note.valueCents === null
        || !(matchesNote(ref, note) || (note.source === 'santri' && !ref.key && !ref.series && !ref.issuer));
    });
}

export function enqueueFreightNotes(d: FreightDocument, now = new Date()): FreightDocument {
  if (!needsFreightNotes(d)) return d;
  // Reimporting must not steal a worker's lease or reset its retry delay.
  if (d.noteJob?.status === 'pending' || d.noteJob?.status === 'running') return d;
  return { ...d, noteJob: { status: 'pending', attempts: 0, nextAt: now.toISOString() } };
}

export function finishNoteJob(d: FreightDocument, now = new Date()): NoteJob {
  const attempts = d.noteJob?.attempts || 1;
  if (!needsFreightNotes(d)) return { status: 'done', attempts, nextAt: now.toISOString() };
  const blocked = attempts >= 6 || !d.refs.length;
  return { status: blocked ? 'blocked' : 'pending', attempts,
    nextAt: new Date(now.getTime() + Math.min(360, 5 * 2 ** (attempts - 1)) * 60000).toISOString(),
    message: blocked ? 'Notas incompletas. Revise as referencias e reimporte para tentar novamente.' : 'Consulta pendente; nova tentativa automatica agendada.' };
}
