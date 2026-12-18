import type { NextApiResponse } from 'next';
import automationPrisma from '@/lib/automation-prisma';
import { AuthenticatedRequest, withAuth } from '@/lib/middleware/withAuth';

const ADMIN_ROLES = new Set(['ADMIN', 'GERENTE']);

/**
 * POST /api/admin/automacao/jobs/[id]/reenqueue
 *
 * Devolve um job terminal (FAILED ou CANCELLED) para QUEUED, eliminando a
 * necessidade de editar o status manualmente no banco. O agente pega o job
 * no próximo claim e executa de novo com o mesmo payload.
 *
 * Limpa o estado de execução (agente, erro, timestamps) mas preserva
 * `attempts` — o contador segue sendo o limite global de tentativas.
 */
async function handler(req: AuthenticatedRequest, res: NextApiResponse) {
  if (!ADMIN_ROLES.has(req.user.tipo)) {
    return res.status(403).json({ message: 'Acesso restrito a administradores' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  if (!id) {
    return res.status(400).json({ success: false, message: 'id do job é obrigatório' });
  }

  try {
    const updated = await automationPrisma.job.updateMany({
      where: { id, status: { in: ['FAILED', 'CANCELLED'] } },
      data: {
        status: 'QUEUED',
        agentId: null,
        errorMessage: null,
        startedAt: null,
        lastHeartbeatAt: null,
        finishedAt: null,
      },
    });

    if (updated.count === 0) {
      return res.status(409).json({
        success: false,
        message: 'Só é possível reenfileirar jobs FAILED ou CANCELLED.',
      });
    }

    const job = await automationPrisma.job.findUnique({
      where: { id },
      select: { id: true, type: true, status: true, attempts: true },
    });

    return res.status(200).json({ success: true, job });
  } catch (error) {
    console.error('Erro ao reenfileirar job:', error);
    return res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
}

export default withAuth(handler);
