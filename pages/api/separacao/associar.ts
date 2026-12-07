import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from '@/lib/prisma';
import automationPrisma from '@/lib/automation-prisma';
import { calcularFilaSeparacao } from '@/lib/separacao-fila';
import { validarTokenAgenteBiometria } from '@/lib/biometria-agent-auth';

const JOB_TYPE = 'IMPRIMIR_LISTA_SEPARACAO';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, message: 'Método não permitido.' });
  }

  if (!process.env.BIOMETRIA_AGENT_TOKEN) {
    return res.status(500).json({ success: false, message: 'BIOMETRIA_AGENT_TOKEN não está configurado no servidor.' });
  }
  if (!validarTokenAgenteBiometria(req.headers.authorization)) {
    return res.status(401).json({ success: false, message: 'Agente biométrico não autorizado.' });
  }

  const usuarioId = typeof req.body?.usuarioId === 'string' ? req.body.usuarioId : '';
  if (!usuarioId) {
    return res.status(400).json({ success: false, message: 'Usuário identificado não informado.' });
  }

  try {
    const usuario = await prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: { id: true, nome: true, ativo: true, codigoAdm: true, senhaAdm: true, biometria: true },
    });

    if (!usuario || !usuario.ativo || !usuario.biometria || usuario.codigoAdm === null || !usuario.senhaAdm) {
      return res.status(401).json({ success: false, message: 'Separador inativo ou sem cadastro ADM e biométrico completo.' });
    }

    const username = process.env.API_EXTERNA_USERNAME;
    const password = process.env.API_EXTERNA_PASSWORD;
    if (!username || !password) {
      return res.status(500).json({ success: false, message: 'Credenciais da API externa não configuradas.' });
    }

    const pedidoIdRecebido = Number(req.body?.pedidoId);
    let proximo: { pedidoId: number } | undefined =
      Number.isInteger(pedidoIdRecebido) && pedidoIdRecebido > 0
        ? { pedidoId: pedidoIdRecebido }
        : undefined;

    if (!proximo) {
      const fila = await calcularFilaSeparacao({ username, password });
      proximo = fila[0];
    }

    if (!proximo) {
      return res.status(404).json({ success: false, message: 'Não há pedidos aguardando separação.' });
    }

    const conflito = await prisma.pedidos.findFirst({
      where: {
        status: 'EM_SEPARACAO',
        OR: [{ pedidoId: proximo.pedidoId }, { usuarioId: usuario.id }],
      },
      select: { pedidoId: true, usuarioId: true },
    });
    if (conflito) {
      return res.status(409).json({
        success: false,
        message:
          conflito.usuarioId === usuario.id
            ? `Você já tem uma separação em andamento (pedido ${conflito.pedidoId}).`
            : 'Pedido já está em separação.',
      });
    }

    const associacao = await prisma.pedidos
      .create({
        data: { pedidoId: proximo.pedidoId, usuarioId: usuario.id },
        select: { id: true },
      })
      .catch(async (error) => {
        if (error?.code === 'P2002') return null;
        throw error;
      });
    if (!associacao) {
      return res.status(409).json({
        success: false,
        message: 'Conflito: pedido ou separador já possui separação em andamento.',
      });
    }

    try {
      const job = await automationPrisma.job.create({
        data: {
          type: JOB_TYPE,
          payload: {
            pedidoId: proximo.pedidoId,
            admCodigoSeparador: usuario.codigoAdm,
            admSenhaSeparador: usuario.senhaAdm,
          },
        },
        select: { id: true, type: true, status: true },
      });

      await prisma.pedidos.update({
        where: { id: associacao.id },
        data: { jobId: job.id },
      });

      return res.status(201).json({
        success: true,
        job: { id: job.id, type: job.type, status: job.status },
        pedido: proximo,
        separador: { id: usuario.id, nome: usuario.nome },
      });
    } catch (erroJob) {
      // Remove a associação se não foi possível criar o job para o pedido.
      await prisma.pedidos
        .delete({ where: { id: associacao.id } })
        .catch(() => undefined);
      throw erroJob;
    }
  } catch (error: unknown) {
    console.error('Erro ao associar pedido por biometria:', error);
    const message = error instanceof Error ? error.message : 'Erro interno do servidor';
    return res.status(500).json({ success: false, message });
  }
}
