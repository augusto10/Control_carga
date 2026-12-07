import { adminEndpoint, requireMethod, syncBody, AuditError } from '@/lib/conferencia-faturas/api';
import { getDocuments, saveRevision } from '@/lib/conferencia-faturas/repository';
import { normalizeSantriNote } from '@/lib/conferencia-faturas/santri';
import { apiExternaService } from '@/services/api-externa';
import type { NoteRef, NoteSnapshot } from '@/lib/conferencia-faturas/types';
import { SANTRI_SYNC_MAX_NOTES } from '@/lib/conferencia-faturas/santri';
import { z } from 'zod';
export default adminEndpoint(async (req, res) => {
  requireMethod(req, res, 'POST'); const body = syncBody.parse(req.body);
  const credentials = z.object({ API_EXTERNA_USERNAME: z.string().min(1), API_EXTERNA_PASSWORD: z.string().min(1) }).safeParse(process.env);
  if (!credentials.success) throw new AuditError(503, 'santri_not_configured', 'Configure as credenciais Santri no servidor.');
  const { API_EXTERNA_USERNAME: username, API_EXTERNA_PASSWORD: password } = credentials.data;
  const documents = await getDocuments(body.ids);
  if (documents.length !== body.ids.length) throw new AuditError(404, 'not_found', 'Um dos documentos não foi encontrado.');
  if (documents.reduce((s, d) => s + d.refs.length, 0) > SANTRI_SYNC_MAX_NOTES) throw new AuditError(422, 'too_many_notes', `Consulte documentos com até ${SANTRI_SYNC_MAX_NOTES} notas por solicitação.`);
  const emissionDates = documents.flatMap(d => d.refs.flatMap(ref => ref.date || d.emissionDate ? [ref.date || d.emissionDate!] : []));
  const dateStart = emissionDates.length ? emissionDates.reduce((min, value) => value < min ? value : min) : null;
  const dateEnd = emissionDates.length ? emissionDates.reduce((max, value) => value > max ? value : max) : null;
  const erpNotes = dateStart && dateEnd ? await apiExternaService.listarNotasFiscaisPorPeriodo(dateStart, dateEnd, username, password) : null;
  const cache = new Map<string, Promise<{ note: NoteSnapshot | null; error: boolean; ambiguous: boolean }>>();
  async function lookup(ref: NoteRef, date: string | null) {
    const key = JSON.stringify({ ...ref, date });
    if (!cache.has(key)) cache.set(key, (async () => {
      try {
        const raw = erpNotes
          ? (erpNotes.map(note => ({ note, snapshot: normalizeSantriNote(note) })).filter(item => {
              if (item.snapshot.number.replace(/^0+(?=\d)/, '') !== ref.number.replace(/^0+(?=\d)/, '')) return false;
              if (ref.date && item.snapshot.date !== ref.date) return false;
              if (ref.series && item.snapshot.series !== ref.series) return false;
              if (ref.issuer && item.snapshot.issuer !== ref.issuer) return false;
              return true;
            }).map(item => item.note))
          : ref.key || (ref.series && ref.issuer)
            ? await apiExternaService.consultarNotaParaConferencia({ ...ref, date }, username, password).then(note => note ? [note] : [])
            : null;
        if (raw === null) return { note: null, error: true, ambiguous: false };
        if (!raw.length) return { note: null, error: false, ambiguous: false };
        if (raw.length > 1) return { note: null, error: false, ambiguous: true };
        const note = normalizeSantriNote(raw[0]);
        return note.number.replace(/^0+(?=\d)/, '') === ref.number.replace(/^0+(?=\d)/, '') ? { note, error: false, ambiguous: false } : { note: null, error: false, ambiguous: true };
      } catch (failure) { return { note: null, error: (failure as { code?: string }).code !== 'AMBIGUOUS_NOTE', ambiguous: (failure as { code?: string }).code === 'AMBIGUOUS_NOTE' }; }
    })());
    return cache.get(key)!;
  }
  const results = [];
  // No máximo duas consultas externas simultâneas; lotes pequenos permitem progresso e repetição.
  for (const d of documents) {
    const replies = [];
    for (let i = 0; i < d.refs.length; i += 2) replies.push(...await Promise.all(d.refs.slice(i, i + 2).map(ref => lookup(ref, ref.date || d.notes.find(n => n.number === ref.number && n.series === ref.series)?.date || d.emissionDate || null))));
    const error = replies.some(r => r.error), ambiguous = replies.some(r => r.ambiguous), missing = replies.some(r => !r.note && !r.error && !r.ambiguous);
    const notes = replies.flatMap(r => r.note ? [r.note] : []);
    await saveRevision(d.id, d.version!, req.actorId, 'CONSULTA_SANTRI', error ? 'Consulta indisponível; snapshots anteriores preservados.' : 'Atualização dos dados de referência pela Santri.', current => ({
      ...current, notes: error || ambiguous || missing ? current.notes : notes,
      consultation: { status: error ? 'error' : missing ? 'not_found' : 'ok', at: new Date().toISOString() },
      issues: [...current.issues.filter(s => !s.startsWith('Vínculo ambíguo')), ...(ambiguous ? ['Vínculo ambíguo: confira série, emitente e chave das notas; a resposta Santri não foi associada.'] : [])],
    }));
    results.push({ id: d.id, status: error ? 'error' : ambiguous ? 'ambiguous' : missing ? 'not_found' : 'ok' });
  }
  return res.json({ data: results });
});
