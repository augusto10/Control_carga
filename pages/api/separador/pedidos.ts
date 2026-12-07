import type { NextApiResponse } from 'next';
import { withAuth, AuthenticatedRequest } from '@/lib/middleware/withAuth';
import automationPrisma from '@/lib/automation-prisma';
import prisma from '@/lib/prisma';

/**
 * GET /api/separador/pedidos
 *
 * Central do separador: retorna a separação em andamento e o histórico
 * recente do usuário logado, lendo a tabela `Pedidos` (associações feitas
 * pelo totem). Sem dados do ERP aqui — a página do pedido busca o que
 * precisar via `/api/pedidos/[pedidoId]/logistica`.
 */
async function handler(req: AuthenticatedRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  try {
    const usuarioId = req.user.id;

    const [ativas, finalizadas] = await Promise.all([
      prisma.pedidos.findMany({
        where: { usuarioId, status: 'EM_SEPARACAO' },
        orderBy: { dataAssociacao: 'asc' },
        select: {
          id: true,
          pedidoId: true,
          status: true,
          jobId: true,
          dataAssociacao: true,
        },
      }),
      prisma.pedidos.findMany({
        where: { usuarioId, status: 'FINALIZADO' },
        orderBy: { dataFim: 'desc' },
        take: 30,
        select: {
          id: true,
          pedidoId: true,
          status: true,
          dataAssociacao: true,
          dataFim: true,
        },
      }),
    ]);

    // `Pedidos.jobId` pode apontar para o job IMPRIMIR_LISTA_SEPARACAO (já
    // encerrado) ou para um CONCLUIR_SEPARACAO ainda na fila. Só no segundo
    // caso a central mostra "finalizando no ERP".
    let finalizando = false;
    if (ativas[0]?.jobId) {
      const job = await automationPrisma.job.findUnique({
        where: { id: ativas[0].jobId },
        select: { type: true, status: true },
      });
      finalizando =
        job?.type === 'CONCLUIR_SEPARACAO' &&
        (job.status === 'QUEUED' || job.status === 'RUNNING');
    }

    return res.status(200).json({
      success: true,
      atual: ativas[0] ? { ...ativas[0], finalizando } : null,
      historico: finalizadas,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Erro interno do servidor';
    return res.status(500).json({ success: false, message });
  }
}

export default withAuth(handler);
