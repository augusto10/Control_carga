import { adminEndpoint, AuditError, importRequestBody, requireMethod } from '@/lib/conferencia-faturas/api';
import { combineImportPreviews, parseWorkbook } from '@/lib/conferencia-faturas/import';
import { inspectImport, commitImport } from '@/lib/conferencia-faturas/repository';
import { summarize } from '@/lib/conferencia-faturas/report';
import { groupSantriSyncDocuments, isSantriNoteIdentifiable } from '@/lib/conferencia-faturas/santri';
export const config = { api: { bodyParser: { sizeLimit: '12mb' } } };
function createSantriSyncPlan(preview: ReturnType<typeof parseWorkbook>, inspection: Awaited<ReturnType<typeof inspectImport>>, onlyNew: boolean) {
  const syncableDocuments = preview.documents.filter(document => inspection.syncDocumentIds[document.id]);
  return {
    ...groupSantriSyncDocuments(syncableDocuments.map(document => ({
      id: inspection.syncDocumentIds[document.id],
      noteCount: onlyNew ? inspection.syncDocumentNotes[document.id] : document.refs.length,
      identifiableNoteCount: onlyNew
        ? inspection.syncDocumentIdentifiableNotes[document.id]
        : document.refs.filter(isSantriNoteIdentifiable).length,
    }))),
    conflictsExcluded: preview.documents.length - syncableDocuments.length,
  };
}

export default adminEndpoint(async (req, res) => {
  requireMethod(req, res, 'POST'); const body = importRequestBody.parse(req.body);
  const files = 'files' in body ? body.files : [body];
  let preview;
  try {
    const previews: ReturnType<typeof parseWorkbook>[] = [];
    let documentCount = 0;
    for (const file of files) {
      const parsed = parseWorkbook(Buffer.from(file.content, 'base64'), file.filename, file.carrier, file.invoice);
      documentCount += parsed.documents.length;
      if (documentCount > 5000) throw new Error('O lote ultrapassa o limite de 5.000 documentos.');
      previews.push(parsed);
    }
    preview = previews.length === 1 ? previews[0] : combineImportPreviews(previews);
  }
  catch (e) { throw new AuditError(422, 'invalid_file', e instanceof Error ? e.message : 'Arquivo inválido.'); }
  if (body.confirm) {
    const inspection = await inspectImport(preview);
    const result = await commitImport(preview, req.actorId, body.replace, body.expectedVersions, body.onlyNew);
    return res.json({ data: { ...result, santriSync: createSantriSyncPlan(preview, inspection, body.onlyNew) } });
  }
  const dates = preview.documents.flatMap(d => d.emissionDate ? [d.emissionDate] : []).sort();
  const inspection = await inspectImport(preview);
  const previewInspection = {
    alreadyImported: inspection.alreadyImported,
    conflicts: inspection.conflicts,
    changed: inspection.changed,
    unchanged: inspection.unchanged,
    versions: inspection.versions,
    newCount: inspection.newCount,
    skippedCount: inspection.skippedCount,
  };
  return res.json({ data: { ...previewInspection, santriSync: {
    onlyNew: createSantriSyncPlan(preview, inspection, true),
    replace: createSantriSyncPlan(preview, inspection, false),
  }, filename: preview.filename, filenames: files.map(file => file.filename),
    warnings: preview.warnings, range: { start: dates[0], end: dates[dates.length - 1] }, summary: summarize(preview.documents), sample: preview.documents.slice(0, 10) } });
});
