import type { NextApiResponse } from 'next';
import { withAuth, AuthenticatedRequest } from '@/lib/middleware/withAuth';
import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { JOB_TYPES, resumoJobsPedido } from '@/lib/separacao-jobs';
import { sincronizarLogisticaSnapshot } from '@/lib/logistica-snapshot';
import automationPrisma from '@/lib/automation-prisma';

const SYNC_INTERVAL_MS = 5 * 60_000;
let ultimaTentativaSync = 0;
let sincronizacaoEmAndamento: Promise<unknown> | null = null;

function atualizarSnapshot() {
  if (sincronizacaoEmAndamento) return sincronizacaoEmAndamento;
  if (Date.now() - ultimaTentativaSync < SYNC_INTERVAL_MS) return Promise.resolve();
  const username = process.env.API_EXTERNA_USERNAME;
  const password = process.env.API_EXTERNA_PASSWORD;
  if (!username || !password) return Promise.resolve();
  const hoje = new Date();
  const inicio = new Date(hoje);
  inicio.setDate(inicio.getDate() - 29);
  const dataIso = (data: Date) => data.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  sincronizacaoEmAndamento = sincronizarLogisticaSnapshot({
    username, password, dataInicioIso: dataIso(inicio), dataFimIso: dataIso(hoje),
    limit: 1500, maxDetalhes: 20,
  }).then((resultado) => {
    ultimaTentativaSync = Date.now();
    return resultado;
  }).catch((error) => {
    console.error('[Separa+] Falha ao atualizar snapshot:', error);
  }).finally(() => { sincronizacaoEmAndamento = null; });
  return sincronizacaoEmAndamento;
}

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
    await atualizarSnapshot();
    const usuarioId = req.user.id;
    const hojeBrasil = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    const inicioJanela = new Date(`${hojeBrasil}T03:00:00.000Z`);
    inicioJanela.setUTCDate(inicioJanela.getUTCDate() - 2);

    const [ativas, historico, pedidosNaFila] = await Promise.all([
      prisma.$queryRaw<Array<{ id: string; pedidoId: number; status: string; jobIds: string[]; dataAssociacao: Date; separadorNome: string | null }>>(Prisma.sql`
        SELECT p.id, p."pedidoId", p.status, p."jobIds", p."dataAssociacao", u.nome AS "separadorNome"
        FROM "Pedidos" p
        LEFT JOIN "Usuario" u ON u.id = p."usuarioId"
        WHERE p."usuarioId" = ${usuarioId} AND p.status = 'EM_SEPARACAO'
        ORDER BY p."dataAssociacao" ASC
      `),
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
      prisma.pedidoLogisticaSnapshot.count({
        where: {
          statusCodigo: 'PEDIDO_EM_SEPARACAO',
          tipoEntrega: { in: ['ENT', 'EPG'] },
          dataHoraRecebimento: { gte: inicioJanela },
        },
      }),
    ]);
    const inicioHoje = new Date(`${hojeBrasil}T03:00:00.000Z`);
    const historicoHoje = historico.filter((item) => item.status === 'FINALIZADO' && item.dataFim && item.dataFim >= inicioHoje);
    const jobsConclusao = historicoHoje.length ? await automationPrisma.job.findMany({
      where: { type: JOB_TYPES.CONCLUIR_SEPARACAO, status: 'SUCCESS', OR: historicoHoje.map((item) => ({ payload: { path: ['pedidosId'], equals: item.id } })) },
      select: { payload: true, finishedAt: true },
      orderBy: { finishedAt: 'desc' },
    }) : [];
    const totaisPorSeparacao = new Map<string, { separadas: number; faltantes: number }>();
    for (const job of jobsConclusao) {
      const payload = job.payload as Record<string, unknown>;
      const id = String(payload.pedidosId || '');
      if (totaisPorSeparacao.has(id)) continue;
      if (typeof payload.totalUnidadesSeparadas === 'number' && typeof payload.totalUnidadesFaltantes === 'number') {
        totaisPorSeparacao.set(id, { separadas: payload.totalUnidadesSeparadas, faltantes: payload.totalUnidadesFaltantes });
      }
    }

    // Estado dos jobs sai do banco de automação via ledger jobIds:
    // - finalizando: CONCLUIR_SEPARACAO QUEUED/RUNNING → "finalizando no ERP";
    // - aguardandoImpressao: último IMPRIMIR_LISTA_SEPARACAO não é SUCCESS
    //   → bipagem travada até a lista imprimir;
    // - ultimaFalha: estado do último job FAILED (sem detalhe técnico na central).
    const resumo = await resumoJobsPedido(ativas[0]?.jobIds ?? []);
    const finalizando =
      resumo.ativo?.type === JOB_TYPES.CONCLUIR_SEPARACAO;
    const aguardandoImpressao =
      resumo.ultimaImpressao != null &&
      resumo.ultimaImpressao.status !== 'SUCCESS';
    const ultimaFalha = resumo.ultimaFalha
      ? {
          tipo: resumo.ultimaFalha.type,
          em: resumo.ultimaFalha.finishedAt,
        }
      : null;
    const snapshot = ativas[0]
      ? await prisma.pedidoLogisticaSnapshot.findFirst({
          where: { pedidoId: ativas[0].pedidoId },
          select: { dataHoraRecebimento: true },
        })
      : null;
    const horaRecebimento = snapshot?.dataHoraRecebimento
      ? Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(snapshot.dataHoraRecebimento))
      : null;
    const minutoRecebimento = snapshot?.dataHoraRecebimento
      ? Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', minute: '2-digit' }).format(snapshot.dataHoraRecebimento))
      : null;
    const dataRecebimento = snapshot?.dataHoraRecebimento
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(snapshot.dataHoraRecebimento)
      : null;
    const dataAtual = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const dentroCorte = horaRecebimento === null || minutoRecebimento === null || !dataRecebimento
      ? null
      : dataRecebimento >= dataAtual && horaRecebimento * 60 + minutoRecebimento <= 16 * 60;

    return res.status(200).json({
      success: true,
      atual: ativas[0]
        ? { ...ativas[0], finalizando, aguardandoImpressao, ultimaFalha, dentroCorte }
        : null,
      historico: historico.map((item) => ({ ...item, totais: totaisPorSeparacao.get(item.id) || null })),
      pedidosNaFila,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Erro interno do servidor';
    return res.status(500).json({ success: false, message });
  }
}

export default withAuth(handler);
