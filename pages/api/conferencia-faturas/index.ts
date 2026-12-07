import { z } from 'zod';
import { adminEndpoint, filterSchema, requireMethod } from '@/lib/conferencia-faturas/api';
import { listDocuments, getDocuments, documentHistory } from '@/lib/conferencia-faturas/repository';
import { summarize, chartData, filterDocuments } from '@/lib/conferencia-faturas/report';
import { attachErpNotesToFreightDocuments } from '@/lib/conferencia-faturas/report';
import { evaluateDocument } from '@/lib/conferencia-faturas/calculate';
import { apiExternaService } from '@/services/api-externa';
export default adminEndpoint(async (req, res) => {
  requireMethod(req, res, 'GET');
  if (req.query.id !== undefined) {
    const id = z.string().min(1).max(300).parse(req.query.id);
    const [stored, history] = await Promise.all([getDocuments([id]), documentHistory(id)]);
    let document = stored[0] || null;
    if (document?.refs.length) {
      const credentials = z.object({ API_EXTERNA_USERNAME: z.string().min(1), API_EXTERNA_PASSWORD: z.string().min(1) }).safeParse(process.env);
      if (credentials.success) {
        const noteDates = document.refs.map(ref => ref.date).filter((date): date is string => !!date);
        const start = noteDates.length ? noteDates.reduce((min, date) => date < min ? date : min) : document.emissionDate;
        const end = noteDates.length ? noteDates.reduce((max, date) => date > max ? date : max) : document.emissionDate;
        const notes = start && end ? await apiExternaService.listarNotasFiscaisPorPeriodo(start, end,
          credentials.data.API_EXTERNA_USERNAME, credentials.data.API_EXTERNA_PASSWORD) : null;
        if (notes) document = attachErpNotesToFreightDocuments([document], notes)[0];
      }
    }
    if (document) document = { ...document, evaluation: evaluateDocument(document) };
    return res.json({ data: { document, history } });
  }
  const filters = filterSchema.parse(req.query);
  let documents = await listDocuments({ ...filters, status: undefined, kind: undefined, ...(filters.dateType === 'noteDate' ? { start: undefined, end: undefined } : {}) });
  if (filters.start && filters.end) {
    const credentials = z.object({ API_EXTERNA_USERNAME: z.string().min(1), API_EXTERNA_PASSWORD: z.string().min(1) }).safeParse(process.env);
    if (credentials.success) {
      const noteDates = documents.flatMap(document => document.refs.length && document.emissionDate ? [document.emissionDate] : []);
      const start = noteDates.length ? noteDates.reduce((min, date) => date < min ? date : min) : filters.start;
      const end = noteDates.length ? noteDates.reduce((max, date) => date > max ? date : max) : filters.end;
      const erpNotes = await apiExternaService.listarNotasFiscaisPorPeriodo(start, end,
        credentials.data.API_EXTERNA_USERNAME, credentials.data.API_EXTERNA_PASSWORD);
      if (erpNotes) documents = attachErpNotesToFreightDocuments(documents, erpNotes);
    }
  }
  documents = filterDocuments(documents.map(document => ({ ...document, evaluation: evaluateDocument(document) })), filters);
  const kinds = Array.from(new Set(documents.flatMap(d => [d.evaluation?.kind, d.historicalKind].filter((s): s is string => !!s))));
  return res.json({ data: { documents: filters.all ? documents : documents.slice(filters.page * filters.size, (filters.page + 1) * filters.size),
    summary: summarize(documents), charts: chartData(documents), ids: documents.map(d => d.id), kinds, page: filters.page, size: filters.size } });
});
