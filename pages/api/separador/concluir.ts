import type { NextApiResponse } from 'next';
import { withAuth, AuthenticatedRequest } from '@/lib/middleware/withAuth';
import prisma from '@/lib/prisma';
import {
  criarJobSeparacao,
  ERRO_JOB_EM_ANDAMENTO,
  JOB_TYPES,
} from '@/lib/separacao-jobs';

type ItemBipagemPayload = {
  produtoId: string;
  codigoAdm?: string | null;
  codigoBarras?: string | null;
  quantidadePedida: number;
  quantidadeBipada: number;
};

type ConcluirSeparacaoBody = {
  pedidoId?: number;
  pedido100?: boolean;
  itens?: ItemBipagemPayload[];
};

/**
 * POST /api/separador/concluir
 *
 * O separador conclui a bipagem na central (/separador/[pedidoId]).
 * Enfileira um job CONCLUIR_SEPARACAO para o agente confirmar no ERP e
 * registra o id no ledger `Pedidos.jobIds` — que permanece EM_SEPARACAO até
 * o agente reportar sucesso (sincronizarPedidoDoJob). Falha do job mantém
 * EM_SEPARACAO para nova tentativa pela central.
 */
async function handler(req: AuthenticatedRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  try {
    const body = req.body as ConcluirSeparacaoBody;
    const pedidoId = Number(body?.pedidoId);
    if (!Number.isInteger(pedidoId) || pedidoId <= 0) {
      return res.status(400).json({ success: false, message: 'pedidoId é obrigatório' });
    }

    // Só o dono da separação ativa pode concluí-la.
    const ativa = await prisma.pedidos.findFirst({
      where: { pedidoId, usuarioId: req.user.id, status: 'EM_SEPARACAO' },
      select: { id: true },
    });
    if (!ativa) {
      return res.status(404).json({
        success: false,
        message: 'Nenhuma separação em andamento sua para este pedido.',
      });
    }

    // Credenciais ADM saem do cadastro do usuário logado — nunca do body.
    const usuario = await prisma.usuario.findUnique({
      where: { id: req.user.id },
      select: { codigoAdm: true, senhaAdm: true },
    });
    if (usuario?.codigoAdm == null || !usuario.senhaAdm) {
      return res.status(400).json({
        success: false,
        message: 'Usuário sem credenciais ADM cadastradas.',
      });
    }

    // Itens separados para o agente do ERP: codigoAdm (fallback: código de
    // barras, depois produtoId) + quantidade efetivamente bipada.
    const produtos = (Array.isArray(body.itens) ? body.itens : [])
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        codigoAdm: String(item.codigoAdm || item.codigoBarras || item.produtoId || '').trim(),
        quantidade: Math.max(0, Number(item.quantidadeBipada) || 0),
      }))
      .filter((produto) => produto.codigoAdm.length > 0);

    // O helper resolve a idempotência (clique duplo devolve o job ativo do
    // mesmo tipo) e bloqueia se outro tipo de job está ativo na linha
    // (ex.: IMPRIMIR_LISTA_SEPARACAO ainda na fila).
    let job: { id: string; type: string; status: string };
    try {
      ({ job } = await criarJobSeparacao(ativa.id, JOB_TYPES.CONCLUIR_SEPARACAO, {
        admCodigoSeparador: usuario.codigoAdm,
        admSenhaSeparador: usuario.senhaAdm,
        produtos,
        totalUnidadesSeparadas: (body.itens || []).reduce((total, item) => total + Math.max(0, Number(item.quantidadeBipada) || 0), 0),
        totalUnidadesFaltantes: (body.itens || []).reduce((total, item) => total + Math.max(0, (Number(item.quantidadePedida) || 0) - (Number(item.quantidadeBipada) || 0)), 0),
      }));
    } catch (erroJob) {
      if (erroJob instanceof Error && erroJob.message === ERRO_JOB_EM_ANDAMENTO) {
        return res.status(409).json({
          success: false,
          message: 'Automação em andamento para este pedido. Aguarde e tente de novo.',
        });
      }
      throw erroJob;
    }

    // Registra quem separou e se o pedido ficou 100% bipado (conferência usa depois).
    const numeroPedido = String(pedidoId);
    const pedidoBase =
      (await prisma.pedido.findFirst({ where: { numeroPedido } })) ||
      (await prisma.pedido.create({ data: { numeroPedido } }));
    await prisma.pedidoConferido.upsert({
      where: { pedidoId: pedidoBase.id },
      update: {
        separadorId: req.user.id,
        pedido100: Boolean(body?.pedido100),
      },
      create: {
        pedidoId: pedidoBase.id,
        separadorId: req.user.id,
        pedido100: Boolean(body?.pedido100),
      },
    });

    return res.status(200).json({
      success: true,
      job: { id: job.id, type: job.type, status: job.status },
    });
  } catch (error: unknown) {
    console.error('[separador/concluir] Falha ao criar job:', error);
    return res.status(500).json({ success: false, message: 'Não foi possível concluir a separação. Tente novamente.' });
  }
}

export default withAuth(handler);
