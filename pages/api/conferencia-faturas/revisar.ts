import { adminEndpoint, reviewBody, requireMethod } from '@/lib/conferencia-faturas/api';
import { saveRevision } from '@/lib/conferencia-faturas/repository';
import { applyReview } from '@/lib/conferencia-faturas/review';
export default adminEndpoint(async (req, res) => {
  requireMethod(req, res, 'POST'); const body = reviewBody.parse(req.body);
  const document = await saveRevision(body.id, body.version, req.actorId, 'REVISAO', body.justification, d => {
    return applyReview(d, body);
  });
  return res.json({ data: document });
});
