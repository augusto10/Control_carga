import prisma from '@/lib/prisma';
import { JOB_TYPES } from '@/lib/separacao-jobs';

const TIPOS_SINCRONIZADOS = new Set<string>(Object.values(JOB_TYPES));

/**
 * Sincroniza o `Pedidos` vinculado a um job de automação quando o job termina.
 *
 * Chamada pelos dois caminhos que podem encerrar o job:
 * - `pages/api/automacao/jobs/[id]/complete.ts` (reporte do agente)
 * - `pages/api/automacao/jobs/claim.ts` (timeout de heartbeat ≥ 3 tentativas)
 *
 * Matriz de resultado por tipo:
 * - IMPRIMIR_LISTA_SEPARACAO SUCCESS → segue EM_SEPARACAO (a impressão só
 *   libera a bipagem — o gate lê o Job via resumoJobsPedido).
 * - IMPRIMIR_LISTA_SEPARACAO FAILED  → FALHA_AUTOMACAO (pedido volta à fila).
 * - CONCLUIR_SEPARACAO SUCCESS       → FINALIZADO.
 * - CONCLUIR_SEPARACAO FAILED        → segue EM_SEPARACAO (separação física já
 *   aconteceu; separador retenta pela central — motivo fica no Job.errorMessage).
 * - Outros tipos (ex.: ALTERAR_QTD_ITENS_SEPARACAO) → só log, nunca finaliza.
 *
 * Localização da linha, em ordem de confiança:
 * 1. `pedidosId` do payload → linha exata (jobs criados pelo helper).
 * 2. `jobIds has jobId`     → pertencimento (job pushado sem pedidosId).
 * 3. `pedidoId` do payload  → último recurso, só para jobs legados.
 */
export async function sincronizarPedidoDoJob(args: {
  jobId: string;
  tipo?: string | null;
  sucesso: boolean;
  pedidosId?: string;
  pedidoId?: number;
}): Promise<void> {
  const { jobId, tipo, sucesso, pedidosId, pedidoId } = args;

  if (!tipo || !TIPOS_SINCRONIZADOS.has(tipo)) {
    return; // job não vinculado a separação — nada a fazer
  }

  try {
    let ativa = pedidosId
      ? await prisma.pedidos.findFirst({
          where: { id: pedidosId, status: 'EM_SEPARACAO' },
          select: { id: true },
        })
      : null;

    if (!ativa) {
      ativa = await prisma.pedidos.findFirst({
        where: { jobIds: { has: jobId }, status: 'EM_SEPARACAO' },
        select: { id: true },
      });
    }

    if (!ativa && Number.isInteger(pedidoId)) {
      ativa = await prisma.pedidos.findFirst({
        where: { pedidoId, status: 'EM_SEPARACAO' },
        select: { id: true },
      });
    }

    if (!ativa) {
      console.warn(
        `Sincronização do job ${jobId} (${tipo}): nenhum Pedidos EM_SEPARACAO` +
          ` encontrado (pedidosId=${pedidosId ?? '—'}, pedidoId=${pedidoId ?? '—'}).`
      );
      return;
    }

    if (tipo === JOB_TYPES.IMPRIMIR_LISTA_SEPARACAO) {
      if (sucesso) return; // só libera bipagem; status já é EM_SEPARACAO
      await prisma.pedidos.update({
        where: { id: ativa.id },
        data: { status: 'FALHA_AUTOMACAO', dataFim: new Date() },
      });
      return;
    }

    if (tipo === JOB_TYPES.CONCLUIR_SEPARACAO) {
      if (!sucesso) return; // segue EM_SEPARACAO para retry na central
      await prisma.pedidos.update({
        where: { id: ativa.id },
        data: { status: 'FINALIZADO', dataFim: new Date() },
      });
      return;
    }

    console.warn(
      `Sincronização do job ${jobId}: tipo ${tipo} sem ação definida — nenhuma mudança.`
    );
  } catch (error) {
    // Nunca deixar a sincronização derrubar o fluxo do agente:
    // o job já está correto; um Pedidos dessincronizado só atrasa a fila.
    console.error(`Erro ao sincronizar Pedidos do job ${jobId}:`, error);
  }
}
