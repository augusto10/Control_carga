import type { NextApiResponse } from 'next';
import { withAuth, AuthenticatedRequest } from '@/lib/middleware/withAuth';
import automationPrisma from '@/lib/automation-prisma';
import prisma from '@/lib/prisma';

const JOB_TYPE = 'CONCLUIR_SEPARACAO';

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
 * vincula o jobId ao `Pedidos` — que permanece EM_SEPARACAO até o agente
 * reportar sucesso (sincronizarPedidoDoJob). Falha do job volta a
 * EM_SEPARACAO com jobId limpo para nova tentativa.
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
      select: { id: true, jobId: true },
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

    // Idempotência: clique duplo/retry não pode criar um segundo job — senão
    // o agente executa o mais antigo enquanto Pedidos.jobId aponta para o
    // mais novo, e a sincronização no complete não localiza o registro.
    if (ativa.jobId) {
      const jobExistente = await automationPrisma.job.findUnique({
        where: { id: ativa.jobId },
        select: { id: true, type: true, status: true },
      });
      if (
        jobExistente?.type === JOB_TYPE &&
        (jobExistente.status === 'QUEUED' || jobExistente.status === 'RUNNING')
      ) {
        return res.status(200).json({
          success: true,
          job: { id: jobExistente.id, type: jobExistente.type, status: jobExistente.status },
        });
      }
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

    const job = await automationPrisma.job.create({
      data: {
        type: JOB_TYPE,
        payload: {
          pedidoId,
          admCodigoSeparador: usuario.codigoAdm,
          admSenhaSeparador: usuario.senhaAdm,
          produtos,
        },
      },
      select: { id: true, type: true, status: true },
    });

    await prisma.pedidos.update({
      where: { id: ativa.id },
      data: { jobId: job.id },
    });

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
    const message = error instanceof Error ? error.message : 'Erro interno do servidor';
    return res.status(500).json({ success: false, message });
  }
}

export default withAuth(handler);
