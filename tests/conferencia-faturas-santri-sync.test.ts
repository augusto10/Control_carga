import assert from 'node:assert/strict';
import { groupSantriSyncDocuments } from '../lib/conferencia-faturas/santri';

const plan = groupSantriSyncDocuments([
  { id: 'a', noteCount: 7, identifiableNoteCount: 7 },
  { id: 'b', noteCount: 5, identifiableNoteCount: 5 },
  { id: 'c', noteCount: 4, identifiableNoteCount: 4 },
  { id: 'd', noteCount: 9, identifiableNoteCount: 9 },
  { id: 'e', noteCount: 1, identifiableNoteCount: 1 },
  { id: 'f', noteCount: 1, identifiableNoteCount: 1 },
  { id: 'g', noteCount: 1, identifiableNoteCount: 1 },
  { id: 'h', noteCount: 1, identifiableNoteCount: 1 },
  { id: 'i', noteCount: 1, identifiableNoteCount: 1 },
  { id: 'sem-nota', noteCount: 0, identifiableNoteCount: 0 },
  { id: 'mais-de-12-notas', noteCount: 13, identifiableNoteCount: 13 },
  { id: 'identidade-incompleta', noteCount: 2, identifiableNoteCount: 1 },
  { id: 'a', noteCount: 7, identifiableNoteCount: 7 },
]);

assert.deepEqual(plan.groups, [['a', 'b'], ['c'], ['d', 'e', 'f', 'g'], ['h', 'i']]);
assert.equal(plan.withoutReferences, 1);
assert.equal(plan.overLimit, 1);
assert.equal(plan.unverifiable, 1);
console.log('Santri: agrupamento automático limitado por documentos/notas verificado.');
