import { adminEndpoint, requireMethod, syncBody, AuditError } from '@/lib/conferencia-faturas/api';
import { getDocuments } from '@/lib/conferencia-faturas/repository';
import { synchronizeFreightNotes } from '@/lib/conferencia-faturas/sync-notes';
export default adminEndpoint(async (req, res) => {
  requireMethod(req, res, 'POST');
  const body = syncBody.parse(req.body);
  const documents = await getDocuments(body.ids);
  if (documents.length !== body.ids.length) throw new AuditError(404, 'not_found', 'Documento nao encontrado.');
  return res.json({ data: await synchronizeFreightNotes(documents, req.actorId) });
});
