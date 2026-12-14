import { z } from 'zod';
import { adminEndpoint, AuditError, dateSchema, requireMethod } from '@/lib/conferencia-faturas/api';
import { readSsw } from '@/lib/conferencia-faturas/ssw-browser';
import { commitImport, inspectImport } from '@/lib/conferencia-faturas/repository';
import { CARRIERS } from '@/lib/conferencia-faturas/types';

const bodySchema = z.object({ carrier: z.enum(CARRIERS), payer: z.string().regex(/^\d{14}$/), start: dateSchema, end: dateSchema,
  invoice: z.string().regex(/^\d{1,20}$/).optional(),
}).refine(b => b.start <= b.end && Date.parse(b.end) - Date.parse(b.start) <= 366 * 86400000, 'Consulte até um ano por vez.');
export default adminEndpoint(async (req, res) => {
  requireMethod(req, res, 'POST');
  const body = bodySchema.parse(req.body), result = await readSsw(body);
  if (!result.preview) return res.json({ data: { invoices: result.invoices } });
  const preview = result.preview, inspection = await inspectImport(preview);
  if (inspection.conflicts.length) throw new AuditError(409, 'ssw_invoice_conflict', inspection.conflicts.join(' '));
  // Never replace reviewed documents or Santri snapshots during an unattended refresh.
  if (inspection.changed.length) throw new AuditError(409, 'ssw_review_required', 'Esta fatura já contém documentos com dados diferentes. Revise pela importação de arquivo antes de atualizar. Os dados anteriores foram preservados.');
  const saved = await commitImport(preview, req.actorId, false, {});
  return res.json({ data: { ...saved, documents: preview.documents.length, amountCents: preview.documents.reduce((n, d) => n + d.amountCents, 0) } });
});
