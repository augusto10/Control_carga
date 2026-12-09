import prisma from '@/lib/prisma';

/**
 * Sincroniza o `Pedidos` vinculado a um job de automação
 * (`IMPRIMIR_LISTA_SEPARACAO` ou `CONCLUIR_SEPARACAO`) quando o job termina.
 *
 * Chamada pelos dois caminhos que podem encerrar o job:
 * - `pages/api/automacao/jobs/[id]/complete.ts` (reporte do agente)
 * - `pages/api/automacao/jobs/claim.ts` (timeout de heartbeat ≥ 3 tentativas)
 *
 * - Sucesso → FINALIZADO.
 * - Falha   → `falhaStatus`:
 *   - FALHA_AUTOMACAO (padrão, IMPRIMIR_LISTA_SEPARACAO): como
 *     `calcularFilaSeparacao` só exclui EM_SEPARACAO, o pedido volta à fila
 *     do totem para ser associado de novo.
 *   - EM_SEPARACAO (CONCLUIR_SEPARACAO): a separação física já aconteceu —
 *     o pedido não pode voltar à fila; apenas liberamos o `jobId` para que
 *     o separador possa tentar concluir de novo pela central.
 *
 * `pedidoId` é fallback para quando `Pedidos.jobId` ficou apontando para
 * outro job (ex.: dois cliques em "concluir" criam dois jobs; o agente
 * executa o mais antigo, mas o campo guarda o mais novo).
 */
export async function sincronizarPedidoDoJob(
  jobId: string,
  sucesso: boolean,
  falhaStatus: 'FALHA_AUTOMACAO' | 'EM_SEPARACAO' = 'FALHA_AUTOMACAO',
  pedidoId?: number
): Promise<void> {
  try {
    let ativa = await prisma.pedidos.findFirst({
      where: { jobId, status: 'EM_SEPARACAO' },
      select: { id: true },
    });

    if (!ativa && Number.isInteger(pedidoId)) {
      ativa = await prisma.pedidos.findFirst({
        where: { pedidoId, status: 'EM_SEPARACAO' },
        select: { id: true },
      });
    }

    if (!ativa) {
      console.warn(
        `Sincronização do job ${jobId}: nenhum Pedidos EM_SEPARACAO encontrado` +
          ` (pedidoId=${pedidoId ?? 'desconhecido'}).`
      );
      return;
    }

    await prisma.pedidos.update({
      where: { id: ativa.id },
      data: sucesso
        ? { status: 'FINALIZADO', dataFim: new Date() }
        : falhaStatus === 'EM_SEPARACAO'
          ? { status: 'EM_SEPARACAO', jobId: null }
          : { status: falhaStatus, dataFim: new Date() },
    });
  } catch (error) {
    // Nunca deixar a sincronização derrubar o fluxo do agente:
    // o job já está correto; um Pedidos dessincronizado só atrasa a fila.
    console.error(`Erro ao sincronizar Pedidos do job ${jobId}:`, error);
  }
}
