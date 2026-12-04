import type { NoteRef } from './types';
const canonicalNumber = (s: string | null) => s?.replace(/^0+(?=\d)/, '') || '';
export function matchesNote(ref: NoteRef, note: NoteRef): boolean {
  if (canonicalNumber(ref.number) !== canonicalNumber(note.number)) return false;
  if (ref.key) return ref.key === note.key && (!ref.series || canonicalNumber(ref.series) === canonicalNumber(note.series)) && (!ref.issuer || ref.issuer === note.issuer);
  return !!ref.series && !!ref.issuer && canonicalNumber(ref.series) === canonicalNumber(note.series) && ref.issuer === note.issuer;
}
