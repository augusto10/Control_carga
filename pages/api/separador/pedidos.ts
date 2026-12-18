import type { NextApiResponse } from 'next';
import { withAuth, AuthenticatedRequest } from '@/lib/middleware/withAuth';
import prisma from '@/lib/prisma';
import { JOB_TYPES, resumoJobsPedido } from '@/lib/separacao-jobs';

/**
 * GET /api/separador/pedidos
 *
 * Central do separador: retorna a separação em andamento e o histórico
 * recente do usuário logado, lendo a tabela `Pedidos` (associações feitas
 * pelo totem) + o resumo dos jobs no banco de automação. Sem dados do ERP
 * aqui — a página do pedido busca o que precisar via
 * `/api/pedidos/[pedidoId]/logistica`.
 */
async function handler(req: AuthenticatedRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  try {
    const usuarioId = req.user.id;

    const [ativas, historico] = await Promise.all([
      prisma.pedidos.findMany({
        where: { usuarioId, status: 'EM_SEPARACAO' },
        orderBy: { dataAssociacao: 'asc' },
        select: {
          id: true,
          pedidoId: true,
          status: true,
          jobIds: true,
          dataAssociacao: true,
        },
      }),
      // Histórico inclui FALHA_AUTOMACAO: o separador vê que a separação
      // voltou à fila do totem (badge própria na central).
      prisma.pedidos.findMany({
        where: { usuarioId, status: { in: ['FINALIZADO', 'FALHA_AUTOMACAO'] } },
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

    // Estado dos jobs sai do banco de automação via ledger jobIds:
    // - finalizando: CONCLUIR_SEPARACAO QUEUED/RUNNING → "finalizando no ERP";
    // - aguardandoImpressao: último IMPRIMIR_LISTA_SEPARACAO não é SUCCESS
    //   → bipagem travada até a lista imprimir;
    // - ultimaFalha: errorMessage do último job FAILED (banner na central).
    const resumo = await resumoJobsPedido(ativas[0]?.jobIds ?? []);
    const finalizando =
      resumo.ativo?.type === JOB_TYPES.CONCLUIR_SEPARACAO;
    const aguardandoImpressao =
      resumo.ultimaImpressao != null &&
      resumo.ultimaImpressao.status !== 'SUCCESS';
    const ultimaFalha = resumo.ultimaFalha
      ? {
          tipo: resumo.ultimaFalha.type,
          errorMessage: resumo.ultimaFalha.errorMessage,
          em: resumo.ultimaFalha.finishedAt,
        }
      : null;

    return res.status(200).json({
      success: true,
      atual: ativas[0]
        ? { ...ativas[0], finalizando, aguardandoImpressao, ultimaFalha }
        : null,
      historico,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Erro interno do servidor';
    return res.status(500).json({ success: false, message });
  }
}

export default withAuth(handler);
