import { z } from 'zod';
import { adminEndpoint, requireMethod, dateSchema, filterSchema } from '@/lib/conferencia-faturas/api';
import { listDocuments } from '@/lib/conferencia-faturas/repository';
import { apiExternaService } from '@/services/api-externa';
const bodySchema = z.object({ start: dateSchema, end: dateSchema }).refine(value => value.start <= value.end, 'Data inicial deve ser anterior à final.');
export default adminEndpoint(async (req, res) => {
  requireMethod(req, res, 'POST');
  const { start, end } = bodySchema.parse(req.body);
  const credentials = z.object({ API_EXTERNA_USERNAME: z.string().min(1), API_EXTERNA_PASSWORD: z.string().min(1) }).safeParse(process.env);
  if (!credentials.success) return res.status(503).json({ error: { code: 'santri_not_configured', message: 'Configure as credenciais do ERP no servidor.' } });
  const documents = await listDocuments(filterSchema.parse({ start, end, dateType: 'emissionDate', page: 0, size: 100, all: '1' }));
  const from = start;
  const to = end;
  const notes = await apiExternaService.listarNotasFiscaisPorPeriodo(from, to, credentials.data.API_EXTERNA_USERNAME,
    credentials.data.API_EXTERNA_PASSWORD);
  if (!notes) return res.status(503).json({ error: { code: 'erp_unavailable', message: 'Não foi possível consultar as notas do ERP.' } });
  return res.json({ data: { notes, documents } });
});
