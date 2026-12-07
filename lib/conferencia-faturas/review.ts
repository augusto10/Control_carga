import { matchesNote } from './identity';
import type { FreightDocument, NoteRef, Profile } from './types';

export function currentIssues(d: FreightDocument): string[] {
  return d.issues.filter(issue => {
    if (issue.startsWith('UF ausente:')) return !d.uf;
    if (issue.startsWith('Série e emitente da NF')) return !d.refs.length || !d.refs.every(ref =>
      !!ref.key || (!!ref.series && !!ref.issuer) || d.notes.filter(n => n.source === 'santri' && n.number.replace(/^0+(?=\d)/, '') === ref.number.replace(/^0+(?=\d)/, '')).length === 1);
    return true;
  });
}

export function applyReview(d: FreightDocument, body: { profile?: Profile | null; variant?: FreightDocument['variant']; uf?: string; city?: string; refs?: NoteRef[]; manualExpectedCents?: number | null; justification?: string }): FreightDocument {
  const next = { ...d,
    ...(body.profile !== undefined ? { profile: body.profile } : {}),
    ...(body.variant !== undefined ? { variant: body.variant } : {}),
    ...(body.uf !== undefined ? { uf: body.uf } : {}),
    ...(body.city !== undefined ? { city: body.city } : {}),
    ...(body.manualExpectedCents !== undefined ? { manualExpectedCents: body.manualExpectedCents, manualExpectedJustification: body.manualExpectedCents === null ? null : body.justification || null } : {}),
  };
  if (body.refs) {
    next.refs = body.refs;
    next.notes = d.notes.filter(n => body.refs!.some(r => matchesNote(r, n) || (n.source === 'santri' && !r.key && !r.series && !r.issuer && d.notes.filter(candidate => candidate.number.replace(/^0+(?=\d)/, '') === r.number.replace(/^0+(?=\d)/, '')).length === 1 && n.number.replace(/^0+(?=\d)/, '') === r.number.replace(/^0+(?=\d)/, ''))));
    next.issues = d.issues.filter(s => !s.startsWith('Vínculo ambíguo'));
    delete next.consultation;
  }
  next.issues = currentIssues(next);
  return next;
}
