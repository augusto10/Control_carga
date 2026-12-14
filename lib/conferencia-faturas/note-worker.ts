import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getDocuments, saveRevision } from './repository';
import { finishNoteJob, needsFreightNotes } from './note-job';
import { synchronizeFreightNotes } from './sync-notes';

export async function processFreightNoteQueue() {
  // Recover records created before the queue existed, in small bounded batches.
  const unqueued = await prisma.faturaFreteDocumento.findMany({
    where: { OR: [{ payload: { path: ['noteJob'], equals: Prisma.JsonNull } }, { payload: { path: ['noteJob', 'status'], equals: 'blocked' } }] },
    orderBy: { updatedAt: 'asc' }, take: 50,
  });
  for (const row of unqueued) {
    const document = row.payload as unknown as import('./types').FreightDocument;
    if (!needsFreightNotes(document) || !document.refs.length) continue;
    if (document.noteJob?.status === 'blocked' && Date.now() - new Date(document.noteJob.nextAt).getTime() < 24 * 3600000) continue;
    try {
      await saveRevision(row.id, row.version, 'automatico-santri', 'AGENDAMENTO_SANTRI', 'Consulta automatica de notas faltantes.', d => ({ ...d, noteJob: { status: 'pending', attempts: 0, nextAt: new Date().toISOString() } }));
    } catch { /* Another worker or editor updated this record. */ }
  }
  const lease = randomUUID();
  const now = new Date();
  const expires = new Date(now.getTime() + 10 * 60000).toISOString();
  // Claim atomically. Expired leases recover work after a process restart.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    WITH candidate AS (
      SELECT id FROM "FaturaFreteDocumento"
      WHERE payload->'noteJob'->>'status' IN ('pending', 'running')
        AND payload->'noteJob'->>'nextAt' <= ${now.toISOString()}
      ORDER BY payload->'noteJob'->>'nextAt', id
      FOR UPDATE SKIP LOCKED LIMIT 1
    )
    UPDATE "FaturaFreteDocumento" d
    SET payload = jsonb_set(d.payload, '{noteJob}',
      (d.payload->'noteJob') || jsonb_build_object('status', 'running', 'lease', ${lease}::text,
        'nextAt', ${expires}::text, 'attempts', COALESCE((d.payload->'noteJob'->>'attempts')::int, 0) + 1)),
      version = d.version + 1, "updatedAt" = CURRENT_TIMESTAMP
    FROM candidate WHERE d.id = candidate.id RETURNING d.id
  `;
  if (!rows.length) return { processed: 0 };
  const [document] = await getDocuments([rows[0].id]);
  try {
    if (!needsFreightNotes(document) || (document.noteJob?.attempts || 0) > 6) {
      await saveRevision(document.id, document.version!, 'automatico-santri', 'CONSULTA_SANTRI', 'Finalizacao da fila de notas.', d => ({ ...d, noteJob: finishNoteJob(d) }));
    } else {
      await synchronizeFreightNotes([document], 'automatico-santri');
    }
  } catch {
    // Re-read after optimistic conflicts, preserving edits and other workers.
    const [current] = await getDocuments([document.id]);
    if (current?.noteJob?.lease === lease) {
      await saveRevision(current.id, current.version!, 'automatico-santri', 'CONSULTA_SANTRI', 'Falha na consulta; nova tentativa registrada.', d => {
        const updated = { ...d, consultation: { status: 'error' as const, at: new Date().toISOString() } };
        return { ...updated, noteJob: finishNoteJob(updated) };
      });
    }
  }
  return { processed: 1 };
}
