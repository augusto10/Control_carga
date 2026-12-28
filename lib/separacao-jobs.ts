import automationPrisma from '@/lib/automation-prisma';
import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';

/**
 * Helpers dos jobs de separação (banco de automação) ↔ linha `Pedidos`
 * (banco principal). Não há FK cross-database: a ponte é o ledger
 * `Pedidos.jobIds` + `pedidosId`/`pedidoId` no payload do Job.
 *
 * Regra de ouro: 1 job ativo por linha Pedidos — garantida por este helper
 * (todo job de separação deve ser criado via `criarJobSeparacao`).
 */

export const JOB_TYPES = {
  IMPRIMIR_LISTA_SEPARACAO: 'IMPRIMIR_LISTA_SEPARACAO',
  CONCLUIR_SEPARACAO: 'CONCLUIR_SEPARACAO',
  ALTERAR_QTD_ITENS_SEPARACAO: 'ALTERAR_QTD_ITENS_SEPARACAO',
} as const;

/** Erro lançado quando há outro tipo de job ativo na linha (caller → 409). */
export const ERRO_JOB_EM_ANDAMENTO = 'JOB_EM_ANDAMENTO';

const STATUS_JOB_ATIVO = new Set(['QUEUED', 'RUNNING']);

const SELECT_JOB_RESUMO = {
  id: true,
  type: true,
  status: true,
  errorMessage: true,
  finishedAt: true,
} as const;

export type ResumoJob = {
  id: string;
  type: string;
  status: string;
  errorMessage: string | null;
  finishedAt: Date | null;
};

/** Job QUEUED/RUNNING entre os `jobIds` da linha — ou null. */
export async function buscarJobAtivo(jobIds: string[]): Promise<ResumoJob | null> {
  if (jobIds.length === 0) return null;
  return automationPrisma.job.findFirst({
    where: { id: { in: jobIds }, status: { in: ['QUEUED', 'RUNNING'] } },
    orderBy: { createdAt: 'desc' },
    select: SELECT_JOB_RESUMO,
  });
}

export type ResumoJobsPedido = {
  /** Job QUEUED/RUNNING — qualquer tipo. */
  ativo: ResumoJob | null;
  /** Último job IMPRIMIR_LISTA_SEPARACAO criado (qualquer status). */
  ultimaImpressao: ResumoJob | null;
  /** Último job FAILED — origem do motivo de falha exibido ao separador. */
  ultimaFalha: ResumoJob | null;
};

/** Uma única consulta em `Job` resolve ativo + impressão + última falha. */
export async function resumoJobsPedido(jobIds: string[]): Promise<ResumoJobsPedido> {
  if (jobIds.length === 0) {
    return { ativo: null, ultimaImpressao: null, ultimaFalha: null };
  }
  const jobs = await automationPrisma.job.findMany({
    where: { id: { in: jobIds } },
    orderBy: { createdAt: 'desc' },
    select: SELECT_JOB_RESUMO,
  });
  // Falha só conta como "última" se nenhum SUCCESS do mesmo tipo veio
  // depois — senão a tela mostra erro de uma tentativa já superada.
  const ultimaFalha =
    jobs.find(
      (job, indice) =>
        job.status === 'FAILED' &&
        !jobs
          .slice(0, indice) // mais recentes que a falha
          .some((novo) => novo.type === job.type && novo.status === 'SUCCESS')
    ) ?? null;

  return {
    ativo: jobs.find((job) => STATUS_JOB_ATIVO.has(job.status)) ?? null,
    ultimaImpressao:
      jobs.find((job) => job.type === JOB_TYPES.IMPRIMIR_LISTA_SEPARACAO) ?? null,
    ultimaFalha,
  };
}

export type JobCriado = {
  job: { id: string; type: string; status: string };
  /** true quando um job ativo do MESMO tipo já existia (clique duplo/retry). */
  existente: boolean;
};

/**
 * Cria um job de separação vinculado à linha `Pedidos`:
 * - job ativo do mesmo tipo → devolve o existente (idempotência);
 * - job ativo de outro tipo → lança Error(ERRO_JOB_EM_ANDAMENTO);
 * - senão cria o job com `pedidosId`+`pedidoId` no payload e registra o id
 *   no ledger `jobIds`.
 */
export async function criarJobSeparacao(
  pedidosId: string,
  type: string,
  payload: Record<string, unknown>
): Promise<JobCriado> {
  const pedidosRows = await prisma.$queryRaw<Array<{ id: string; pedidoId: number; status: string; jobIds: string[] }>>(Prisma.sql`
    SELECT id, "pedidoId", status, "jobIds"
    FROM "Pedidos"
    WHERE id = ${pedidosId}
    LIMIT 1
  `);
  const pedidos = pedidosRows[0];
  if (!pedidos) {
    throw new Error('Linha Pedidos não encontrada.');
  }
  if (pedidos.status !== 'EM_SEPARACAO') {
    throw new Error('Separação já encerrada.');
  }

  const ativo = await buscarJobAtivo(pedidos.jobIds);
  if (ativo?.type === type) {
    return { job: { id: ativo.id, type: ativo.type, status: ativo.status }, existente: true };
  }
  if (ativo) {
    throw new Error(ERRO_JOB_EM_ANDAMENTO);
  }

  const job = await automationPrisma.job.create({
    data: {
      type,
      payload: { ...payload, pedidosId: pedidos.id, pedidoId: pedidos.pedidoId },
    },
    select: { id: true, type: true, status: true },
  });

  await prisma.$executeRaw(Prisma.sql`
    UPDATE "Pedidos"
    SET "jobIds" = array_append("jobIds", ${job.id})
    WHERE id = ${pedidos.id}
  `);

  return { job, existente: false };
}
