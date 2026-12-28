import type { NextApiResponse } from 'next';
import { withAuth, AuthenticatedRequest } from '@/lib/middleware/withAuth';
import prisma from '@/lib/prisma';
import automationPrisma from '@/lib/automation-prisma';
import {
  criarJobSeparacao,
  ERRO_JOB_EM_ANDAMENTO,
  JOB_TYPES,
} from '@/lib/separacao-jobs';

type AlteracaoItemBody = {
  produto?: string;
  novaQuantidade?: number | string;
  posicao?: number;
  qtdAtual?: number;
};

type AlterarItensBody = {
  pedidoId?: number;
  itens?: AlteracaoItemBody[];
};

async function linhaAtivaDoUsuario(pedidoId: number, usuarioId: string) {
  return prisma.pedidos.findFirst({
    where: { pedidoId, usuarioId, status: 'EM_SEPARACAO' },
    select: { id: true, jobIds: true },
  });
}

/**
 * /api/separador/alterar-itens
 *
 * POST: o separador registra os totais encontrados (somente redução —
 * o ERP não aceita aumento) e enfileira um job ALTERAR_QTD_ITENS_SEPARACAO
 * para o agente aplicar na rotina do ERP. Todas as alterações do pedido
 * vão agrupadas num único job (a automação aceita 1 pedido por execução).
 *
 * Contrato do payload enviado ao agente:
 *   { pedidoId, pedidosId, itens: [{ produto, novaQuantidade, posicao?, qtdAtual? }] }
 * - produto        = codigoAdm do item (comparação por dígitos no ERP);
 * - novaQuantidade = total encontrado (0 = excluir o item da separação);
 * - posicao        = linha 1-based no grid do ERP (ordem alfabética do
 *                    nome), usada pelo agente como anti-duplicata;
 * - qtdAtual       = quantidade pedida atual, proteção contra estado defasado.
 *
 * Sem credenciais ADM no payload — a senha do ERP vive no agente (ERP_SENHA).
 *
 * GET ?pedidoId=: devolve o job ALTERAR_QTD_ITENS_SEPARACAO mais recente
 * da separação — é o contrato de polling do front enquanto QUEUED/RUNNING.
 */
async function handler(req: AuthenticatedRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    const pedidoId = Number(req.query.pedidoId);
    if (!Number.isInteger(pedidoId) || pedidoId <= 0) {
      return res.status(400).json({ success: false, message: 'pedidoId é obrigatório' });
    }

    try {
      const ativa = await linhaAtivaDoUsuario(pedidoId, req.user.id);
      if (!ativa) {
        return res.status(404).json({
          success: false,
          message: 'Nenhuma separação em andamento sua para este pedido.',
        });
      }

      const job = ativa.jobIds.length
        ? await automationPrisma.job.findFirst({
            where: {
              id: { in: ativa.jobIds },
              type: JOB_TYPES.ALTERAR_QTD_ITENS_SEPARACAO,
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true, status: true, finishedAt: true },
          })
        : null;

      return res.status(200).json({ success: true, job });
    } catch (error: unknown) {
      console.error('[separador/alterar-itens] Falha ao consultar job:', error);
      return res.status(500).json({ success: false, message: 'Não foi possível consultar a automação. Tente novamente.' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  try {
    const body = req.body as AlterarItensBody;
    const pedidoId = Number(body?.pedidoId);
    if (!Number.isInteger(pedidoId) || pedidoId <= 0) {
      return res.status(400).json({ success: false, message: 'pedidoId é obrigatório' });
    }

    const ativa = await linhaAtivaDoUsuario(pedidoId, req.user.id);
    if (!ativa) {
      return res.status(404).json({
        success: false,
        message: 'Nenhuma separação em andamento sua para este pedido.',
      });
    }

    // Validação espelhada no contrato do agente: ≥1 item, produto único,
    // quantidades inteiras >= 0 (o ERP só trabalha com inteiros).
    const produtosVistos = new Set<string>();
    const itens = (Array.isArray(body.itens) ? body.itens : [])
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        const novaQuantidade = Number(item.novaQuantidade);
        if (!Number.isInteger(novaQuantidade) || novaQuantidade < 0) {
          throw new Error(
            `novaQuantidade do produto ${item.produto || '?'} precisa ser inteiro >= 0.`
          );
        }
        const produto = String(item.produto || '').trim();
        if (!produto) {
          throw new Error('Todo item precisa do código do produto (codigoAdm).');
        }
        if (produtosVistos.has(produto)) {
          throw new Error(`Produto ${produto} repetido nos itens.`);
        }
        produtosVistos.add(produto);
        return {
          produto,
          novaQuantidade,
          ...(Number.isInteger(item.posicao) && (item.posicao as number) >= 1
            ? { posicao: item.posicao }
            : {}),
          ...(Number.isInteger(item.qtdAtual) && (item.qtdAtual as number) >= 0
            ? { qtdAtual: item.qtdAtual }
            : {}),
        };
      });

    if (itens.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Informe ao menos um item com quantidade alterada.',
      });
    }

    let job: { id: string; type: string; status: string };
    try {
      ({ job } = await criarJobSeparacao(ativa.id, JOB_TYPES.ALTERAR_QTD_ITENS_SEPARACAO, {
        itens,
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

    return res.status(200).json({
      success: true,
      job: { id: job.id, type: job.type, status: job.status },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Erro interno do servidor';
    const validacao =
      message.includes('novaQuantidade') ||
      message.includes('código do produto') ||
      message.includes('repetido');
    if (!validacao) console.error('[separador/alterar-itens] Falha ao criar job:', error);
    return res.status(validacao ? 400 : 500).json({ success: false, message: validacao ? message : 'Não foi possível iniciar a automação. Tente novamente.' });
  }
}

export default withAuth(handler);
