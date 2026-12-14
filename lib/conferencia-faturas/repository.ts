import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { AuditError } from './api';
import { evaluateDocument } from './calculate';
import { currentIssues } from './review';
import { filterDocuments } from './report';
import { isSantriNoteIdentifiable } from './santri';
import { enqueueFreightNotes } from './note-job';
import type { Filters, FreightDocument, ImportPreview } from './types';

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
type StoredDocument = FreightDocument & { importFingerprint?: string };
function normalizeInvoice(invoice: string) {
  const value = invoice.trim();
  return /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, '') : value;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}
function fingerprint(d: FreightDocument | StoredDocument) {
  const normalized: Record<string, unknown> = { ...d };
  delete normalized.id;
  delete normalized.importFingerprint;
  normalized.invoice = normalizeInvoice(d.invoice);
  return createHash('sha256').update(JSON.stringify(canonical(normalized))).digest('hex');
}
function sameContent(payload: Prisma.JsonValue, document: FreightDocument) {
  const stored = payload as unknown as StoredDocument;
  return stored.importFingerprint === fingerprint(document) || fingerprint(stored) === fingerprint(document);
}
function hydrate(row: { payload: Prisma.JsonValue; version: number; updatedAt: Date }): StoredDocument {
  const d = { ...(row.payload as unknown as StoredDocument), version: row.version, updatedAt: row.updatedAt.toISOString() };
  return { ...d, issues: currentIssues(d), evaluation: evaluateDocument(d) };
}
function fields(d: FreightDocument) {
  return { carrier: d.carrier, invoice: d.invoice, ctrc: d.ctrc, emissionDate: d.emissionDate ? new Date(d.emissionDate + 'T00:00:00Z') : null,
    dueDate: d.dueDate ? new Date(d.dueDate + 'T00:00:00Z') : null, amountCents: d.amountCents };
}
async function existingDocuments(preview: ImportPreview, db = prisma) {
  const groups = Array.from(new Set(preview.documents.map(d => d.carrier))).map(carrier => ({ carrier, ctrc: { in: preview.documents.filter(d => d.carrier === carrier).map(d => d.ctrc) } }));
  return db.faturaFreteDocumento.findMany({ where: { OR: groups } });
}
export async function inspectImport(preview: ImportPreview) {
  const [existing, previous] = await Promise.all([existingDocuments(preview), prisma.faturaFreteLote.findUnique({ where: { hash: preview.hash }, select: { id: true } })]);
  const byKey = new Map(existing.map(d => [`${d.carrier}|${d.ctrc}`, d]));
  const conflicts: string[] = [], changed: string[] = [], unchanged: string[] = [], versions: Record<string, number> = {};
  const documentIds: Record<string, string> = {}, syncDocumentIds: Record<string, string> = {};
  const syncDocumentNotes: Record<string, number> = {}, syncDocumentIdentifiableNotes: Record<string, number> = {};
  for (const d of preview.documents) {
    const old = byKey.get(`${d.carrier}|${d.ctrc}`);
    documentIds[d.id] = old?.id || d.id;
    if (!old) {
      syncDocumentIds[d.id] = d.id;
      syncDocumentNotes[d.id] = d.refs.length;
      syncDocumentIdentifiableNotes[d.id] = d.refs.filter(ref => isSantriNoteIdentifiable(ref) || !!(ref.date || d.emissionDate)).length;
      continue;
    }
    if (normalizeInvoice(old.invoice) !== normalizeInvoice(d.invoice)) { conflicts.push(`${d.ctrc} já pertence à fatura ${old.invoice}.`); continue; }
    syncDocumentIds[d.id] = old.id;
    const storedRefs = (old.payload as unknown as StoredDocument).refs;
    syncDocumentNotes[d.id] = Array.isArray(storedRefs) ? storedRefs.length : 0;
    syncDocumentIdentifiableNotes[d.id] = Array.isArray(storedRefs) ? storedRefs.filter(ref => isSantriNoteIdentifiable(ref) || !!(ref.date || (old.payload as unknown as StoredDocument).emissionDate)).length : 0;
    versions[d.id] = old.version;
    if (sameContent(old.payload, d)) unchanged.push(d.id); else changed.push(d.id);
  }
  return { alreadyImported: !!previous, conflicts, changed, unchanged, versions, documentIds, syncDocumentIds, syncDocumentNotes, syncDocumentIdentifiableNotes,
    newCount: preview.documents.length - changed.length - unchanged.length - conflicts.length,
    skippedCount: changed.length + unchanged.length + conflicts.length };
}
export async function commitImport(preview: ImportPreview, actorId: string, replace: boolean, expectedVersions: Record<string, number>, onlyNew = false) {
  return prisma.$transaction(async tx => {
    async function queueMissingNotes() {
      const rows = await tx.faturaFreteDocumento.findMany({ where: { OR: preview.documents.map(d => ({ carrier: d.carrier, ctrc: d.ctrc })) } });
      const invoices = new Map(preview.documents.map(d => [`${d.carrier}|${d.ctrc}`, normalizeInvoice(d.invoice)]));
      const queued: { id: string; version: number; payload: FreightDocument }[] = [];
      const revisions: Prisma.FaturaFreteRevisaoCreateManyInput[] = [];
      for (const row of rows) {
        if (invoices.get(`${row.carrier}|${row.ctrc}`) !== normalizeInvoice(row.invoice)) continue;
        const before = row.payload as unknown as FreightDocument;
        const after = enqueueFreightNotes(before);
        if (after === before) continue;
        queued.push({ id: row.id, version: row.version, payload: after });
        revisions.push({ documentoId: row.id, actorId, action: 'AGENDAMENTO_SANTRI', justification: 'Busca obrigatoria de notas apos importacao.', before: row.payload as Prisma.InputJsonValue, after: json(after) });
      }
      if (queued.length) {
        const count = await tx.$executeRaw(Prisma.sql`
          UPDATE "FaturaFreteDocumento" d SET payload = q.payload, version = d.version + 1, "updatedAt" = CURRENT_TIMESTAMP
          FROM jsonb_to_recordset(${JSON.stringify(queued)}::jsonb) AS q(id text, version integer, payload jsonb)
          WHERE d.id = q.id AND d.version = q.version
        `);
        if (count !== queued.length) throw new AuditError(409, 'stale_document', 'Documento alterado durante a importacao. Tente novamente.');
        await tx.faturaFreteRevisao.createMany({ data: revisions });
      }
      return queued.length;
    }
    const previous = await tx.faturaFreteLote.findUnique({ where: { hash: preview.hash } });
    if (previous) return { id: previous.id, alreadyImported: true, created: 0, updated: 0, skipped: preview.documents.length, queued: await queueMissingNotes() };
    const groups = Array.from(new Set(preview.documents.map(d => d.carrier))).map(carrier => ({ carrier, ctrc: { in: preview.documents.filter(d => d.carrier === carrier).map(d => d.ctrc) } }));
    const existing = await tx.faturaFreteDocumento.findMany({ where: { OR: groups } });
    const byKey = new Map(existing.map(d => [`${d.carrier}|${d.ctrc}`, d]));
    for (const d of preview.documents) {
      const old = byKey.get(`${d.carrier}|${d.ctrc}`); if (!old) continue;
      if (onlyNew) continue;
      if (normalizeInvoice(old.invoice) !== normalizeInvoice(d.invoice)) throw new AuditError(409, 'duplicate_invoice', `${d.ctrc} já está na fatura ${old.invoice}. Revise antes de importar.`);
      if (!sameContent(old.payload, d)) {
        if (!replace) throw new AuditError(409, 'replace_required', 'Há documentos alterados. Revise a prévia e autorize a atualização.');
        if (expectedVersions[d.id] !== old.version) throw new AuditError(409, 'stale_preview', 'Um documento mudou desde a prévia. Refaça a importação.');
      }
    }
    const newDocs = preview.documents.filter(d => !byKey.has(`${d.carrier}|${d.ctrc}`));
    if (onlyNew && newDocs.length === 0) return { id: null, alreadyImported: false, created: 0, updated: 0, skipped: preview.documents.length, queued: await queueMissingNotes() };
    const lote = await tx.faturaFreteLote.create({ data: { hash: preview.hash, filename: preview.filename, actorId, warnings: json(preview.warnings) } });
    if (newDocs.length) {
      await tx.faturaFreteDocumento.createMany({ data: newDocs.map(d => ({ id: d.id, ...fields(d), loteId: lote.id, payload: json({ ...d, importFingerprint: fingerprint(d) }) })) });
      await tx.faturaFreteRevisao.createMany({ data: newDocs.map(d => ({ documentoId: d.id, actorId, action: 'IMPORTACAO', justification: `Importação ${preview.filename}`, before: {}, after: json(d) })) });
    }
    const updates: {
      id: string;
      expectedVersion: number;
      carrier: string;
      invoice: string;
      ctrc: string;
      emissionDate: string | null;
      dueDate: string | null;
      amountCents: number;
      payload: StoredDocument;
      loteId: string;
    }[] = [];
    const revisions: Prisma.FaturaFreteRevisaoCreateManyInput[] = [];
    for (const d of preview.documents) {
      const old = byKey.get(`${d.carrier}|${d.ctrc}`);
      if (onlyNew || !old || sameContent(old.payload, d)) continue;
      const data = { ...d, id: old.id, importFingerprint: fingerprint(d) };
      updates.push({ id: old.id, expectedVersion: old.version, carrier: d.carrier, invoice: d.invoice, ctrc: d.ctrc,
        emissionDate: d.emissionDate || null, dueDate: d.dueDate || null, amountCents: d.amountCents, payload: data, loteId: lote.id });
      revisions.push({ documentoId: old.id, actorId, action: 'REIMPORTACAO', justification: `Atualização confirmada: ${preview.filename}`, before: old.payload as Prisma.InputJsonValue, after: json(data) });
    }
    if (updates.length) {
      const count = await tx.$executeRaw(Prisma.sql`
        UPDATE "public"."FaturaFreteDocumento" AS documento
        SET "carrier" = dados."carrier",
            "invoice" = dados."invoice",
            "ctrc" = dados."ctrc",
            "emissionDate" = dados."emissionDate",
            "dueDate" = dados."dueDate",
            "amountCents" = dados."amountCents",
            "payload" = dados."payload",
            "loteId" = dados."loteId",
            "version" = documento."version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) AS dados(
          "id" text, "expectedVersion" integer, "carrier" text, "invoice" text, "ctrc" text,
          "emissionDate" date, "dueDate" date, "amountCents" integer, "payload" jsonb, "loteId" text
        )
        WHERE documento."id" = dados."id" AND documento."version" = dados."expectedVersion"
      `);
      if (count !== updates.length) throw new AuditError(409, 'stale_preview', 'Um documento mudou desde a prévia. Refaça a importação.');
      await tx.faturaFreteRevisao.createMany({ data: revisions });
    }
    return { id: lote.id, alreadyImported: false, created: newDocs.length, updated: updates.length,
      skipped: preview.documents.length - newDocs.length - updates.length, queued: await queueMissingNotes() };
  }, { timeout: 15000 });
}
export async function listDocuments(filters: Filters) {
  const dateRange = { ...(filters.start ? { gte: new Date(filters.start + 'T00:00:00Z') } : {}), ...(filters.end ? { lte: new Date(filters.end + 'T00:00:00Z') } : {}) };
  const where = {
    ...(filters.carrier ? { carrier: filters.carrier } : {}), ...(filters.invoice ? { invoice: { contains: filters.invoice, mode: 'insensitive' as const } } : {}),
    ...((filters.start || filters.end) && filters.dateType !== 'noteDate' ? { [filters.dateType === 'dueDate' ? 'dueDate' : 'emissionDate']: dateRange } : {}),
  };
  const orderBy = [{ emissionDate: 'desc' as const }, { id: 'asc' as const }];
  const rows: { payload: Prisma.JsonValue; version: number; updatedAt: Date }[] = [];
  while (rows.length <= 5000) {
    const batch = await prisma.faturaFreteDocumento.findMany({ where, orderBy, skip: rows.length, take: Math.min(500, 5001 - rows.length) });
    rows.push(...batch);
    if (batch.length < 500) break;
  }
  if (rows.length > 5000) throw new AuditError(422, 'range_too_large', 'A consulta ultrapassa 5.000 documentos. Reduza o período ou filtre por transportadora/fatura.');
  return filterDocuments(rows.map(hydrate), filters);
}
export async function getDocuments(ids: string[]) {
  const rows = await prisma.faturaFreteDocumento.findMany({ where: { id: { in: ids } } }); return rows.map(hydrate);
}
export async function saveRevision(id: string, version: number, actorId: string, action: string, justification: string, change: (d: FreightDocument) => FreightDocument) {
  return prisma.$transaction(async tx => {
    const row = await tx.faturaFreteDocumento.findUnique({ where: { id } });
    if (!row) throw new AuditError(404, 'not_found', 'Documento não encontrado.');
    if (row.version !== version) throw new AuditError(409, 'stale_document', 'O documento foi atualizado por outra pessoa. Reabra os detalhes.');
    const data = change(hydrate(row)); delete data.version; delete data.updatedAt; data.evaluation = evaluateDocument(data);
    const updated = await tx.faturaFreteDocumento.updateMany({ where: { id, version }, data: { ...fields(data), payload: json(data), version: { increment: 1 } } });
    if (updated.count !== 1) throw new AuditError(409, 'stale_document', 'O documento foi atualizado por outra pessoa. Reabra os detalhes.');
    await tx.faturaFreteRevisao.create({ data: { documentoId: id, actorId, action, justification, before: row.payload as Prisma.InputJsonValue, after: json(data) } });
    return { ...data, version: version + 1 };
  });
}
export async function documentHistory(id: string) {
  return prisma.faturaFreteRevisao.findMany({ where: { documentoId: id }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, actorId: true, action: true, justification: true, before: true, after: true, createdAt: true } });
}
