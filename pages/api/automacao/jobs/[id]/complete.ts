import type { NextApiResponse } from 'next';
import automationPrisma from '@/lib/automation-prisma';
import {
  AgentAuthenticatedRequest,
  withAgentAuth,
} from '@/lib/middleware/withAgentAuth';
import { sincronizarPedidoDoJob } from '@/lib/separacao-job-sync';

const JOB_TYPE_SEPARACAO = 'IMPRIMIR_LISTA_SEPARACAO';
const JOB_TYPE_CONCLUIR_SEPARACAO = 'CONCLUIR_SEPARACAO';

/**
 * POST /api/automacao/jobs/[id]/complete
 *
 * O agent reporta o resultado do job que está executando.
 *
 * Body:
 *   { "success": true,  "result": { ...qualquer JSON... } }
 *   { "success": false, "errorMessage": "motivo da falha" }
 *
 * Só vale para jobs RUNNING que ESTE agent está executando.
 */
async function handler(req: AgentAuthenticatedRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  if (!id) {
    return res.status(400).json({ success: false, message: 'id do job é obrigatório' });
  }

  const success = req.body?.success;
  if (typeof success !== 'boolean') {
    return res.status(400).json({
      success: false,
      message: 'Informe "success": true|false no body.',
    });
  }

  const errorMessage =
    typeof req.body?.errorMessage === 'string' && req.body.errorMessage.trim()
      ? req.body.errorMessage.trim()
      : null;

  if (!success && !errorMessage) {
    return res.status(400).json({
      success: false,
      message: 'Falha sem errorMessage: descreva o motivo.',
    });
  }

  try {
    // Tipo e payload necessários antes do update: updateMany não retorna o
    // registro. O pedidoId do payload serve de fallback para localizar o
    // Pedidos quando `jobId` divergiu (jobs CONCLUIR_SEPARACAO duplicados).
    const jobAtual = await automationPrisma.job.findUnique({
      where: { id },
      select: { type: true, payload: true },
    });

    const updated = await automationPrisma.job.updateMany({
      where: { id, status: 'RUNNING', agentId: req.agent.id },
      data: {
        status: success ? 'SUCCESS' : 'FAILED',
        result: success ? (req.body?.result ?? null) : undefined,
        errorMessage: success ? null : errorMessage,
        finishedAt: new Date(),
      },
    });

    if (updated.count === 0) {
      return res.status(409).json({
        success: false,
        message: 'Job não está em execução por este agent.',
      });
    }

    // Reflete o resultado no Pedidos do banco principal:
    // sucesso → FINALIZADO; falha → FALHA_AUTOMACAO (pedido volta à fila),
    // exceto CONCLUIR_SEPARACAO que volta a EM_SEPARACAO para retry na central.
    const payloadPedidoId = Number((jobAtual?.payload as { pedidoId?: unknown })?.pedidoId);
    const pedidoId = Number.isInteger(payloadPedidoId) ? payloadPedidoId : undefined;

    if (jobAtual?.type === JOB_TYPE_SEPARACAO) {
      await sincronizarPedidoDoJob(id, success, 'FALHA_AUTOMACAO', pedidoId);
    } else if (jobAtual?.type === JOB_TYPE_CONCLUIR_SEPARACAO) {
      await sincronizarPedidoDoJob(id, success, 'EM_SEPARACAO', pedidoId);
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('Erro ao concluir job:', error);
    return res.status(500).json({ success: false, message: 'Erro interno do servidor' });
  }
}

export default withAgentAuth(handler);
