import type { NextApiRequest, NextApiResponse } from 'next';
import { verify } from 'jsonwebtoken';
import { z } from 'zod';
import { CARRIERS } from './types';
import { SANTRI_SYNC_MAX_DOCUMENTS } from './santri';

export class AuditError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
export interface AdminRequest extends NextApiRequest { actorId: string }
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => { const d = new Date(s + 'T00:00:00Z'); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s; }, 'Data inválida');
export const filterSchema = z.object({
  start: dateSchema.optional(), end: dateSchema.optional(), dateType: z.enum(['emissionDate', 'noteDate', 'dueDate']).default('emissionDate'),
  carrier: z.enum(CARRIERS).optional(), invoice: z.string().max(100).optional(), search: z.string().max(100).optional(), destination: z.string().max(100).optional(),
  status: z.enum(['CONFORME_REFERENCIA', 'DIVERGENTE', 'NOTA_NAO_ENCONTRADA', 'VINCULO_AMBIGUO', 'PENDENTE_REGRA', 'PENDENTE_CONSULTA']).optional(), kind: z.string().max(80).optional(),
  page: z.coerce.number().int().min(0).max(10000).default(0), size: z.coerce.number().int().min(1).max(100).default(25), all: z.enum(['1']).optional(),
}).refine(f => !f.start || !f.end || f.start <= f.end, 'Início deve ser anterior ao fim');
const importFileBody = z.object({ filename: z.string().min(1).max(200).regex(/\.(xls|xlsx|csv|sswweb)$/i), content: z.string().min(4).max(11200000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  carrier: z.enum(CARRIERS).optional(), invoice: z.string().trim().min(1).max(100).optional(), confirm: z.boolean().default(false),
  replace: z.boolean().default(false), onlyNew: z.boolean().default(true), expectedVersions: z.record(z.string(), z.number().int().min(1)).default({}),
});
export const importBody = importFileBody;
export const importBatchBody = z.object({
  files: z.array(importFileBody.pick({ filename: true, content: true, carrier: true, invoice: true })).min(2).max(10),
  confirm: z.boolean().default(false), replace: z.boolean().default(false), onlyNew: z.boolean().default(true),
  expectedVersions: z.record(z.string(), z.number().int().min(1)).default({}),
}).refine(body => body.files.reduce((total, file) => total + file.content.length, 0) <= 11200000, 'O lote ultrapassa o limite de tamanho permitido.');
export const importRequestBody = z.union([importBody, importBatchBody]);
const ref = z.object({ number: z.string().regex(/^\d{1,12}$/), series: z.string().regex(/^\d{1,3}$/).nullable(), issuer: z.string().regex(/^\d{14}$/).nullable(), key: z.string().regex(/^\d{44}$/).nullable(), date: dateSchema.nullable().optional() });
export const reviewBody = z.object({ id: z.string().min(1).max(300), version: z.number().int().min(1), justification: z.string().trim().min(5).max(2000),
  profile: z.enum(['MAIOR', 'PESO', 'VALOR', 'MINIMO']).nullable().optional(), variant: z.enum(['PRINCIPAL', 'ALTERNATIVA']).nullable().optional(),
  uf: z.string().trim().toUpperCase().regex(/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/).optional(),
  city: z.string().trim().min(1).max(150).optional(), refs: z.array(ref).min(1).max(100).optional(),
  manualExpectedCents: z.number().int().min(0).max(100000000).nullable().optional(),
});
export const syncBody = z.object({ ids: z.array(z.string().min(1).max(300)).min(1).max(SANTRI_SYNC_MAX_DOCUMENTS) });

export function adminEndpoint(handler: (req: AdminRequest, res: NextApiResponse) => unknown | Promise<unknown>) {
  return async (req: NextApiRequest, res: NextApiResponse) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const secret = process.env.JWT_SECRET;
    if (!secret) return res.status(503).json({ error: { code: 'auth_not_configured', message: 'A autenticação financeira não está configurada no servidor.' } });
    const token = req.cookies?.auth_token;
    let user: { id: string; tipo: string };
    try {
      if (!token) throw new Error('missing');
      const decoded = verify(token, secret, { algorithms: ['HS256'] });
      const parsed = z.object({ id: z.string().min(1), tipo: z.string() }).safeParse(decoded);
      if (!parsed.success) throw new Error('invalid'); user = parsed.data;
    } catch { return res.status(401).json({ error: { code: 'unauthenticated', message: 'Entre no sistema para consultar faturas.' } }); }
    if (user.tipo !== 'ADMIN') return res.status(403).json({ error: { code: 'forbidden', message: 'A conferência de faturas está disponível apenas para administradores.' } });
    try {
      // Bloquear mutações vindas de outro site; aceitar também clientes autenticados sem Origin.
      if (req.method !== 'GET' && req.headers.origin) {
        const origin = new URL(req.headers.origin);
        if (origin.host !== req.headers.host) throw new AuditError(403, 'invalid_origin', 'Origem da solicitação inválida.');
      }
      (req as AdminRequest).actorId = user.id; return await handler(req as AdminRequest, res);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(422).json({ error: { code: 'invalid_input', message: 'Confira os campos informados.', fields: e.flatten().fieldErrors } });
      if (e instanceof AuditError) return res.status(e.status).json({ error: { code: e.code, message: e.message } });
      const code = (e as { code?: string })?.code;
      if (code === 'P2021' || code === 'P2022') return res.status(503).json({ error: { code: 'migration_required', message: 'A estrutura de conferência ainda precisa ser instalada no banco. Consulte as instruções de implantação.' } });
      if (code === 'P2002') return res.status(409).json({ error: { code: 'concurrent_change', message: 'Outra importação alterou os documentos. Refaça a prévia.' } });
      const name = e instanceof Error ? e.name : typeof e;
      const propertyAccess = e instanceof TypeError
        ? e.message.match(/^Cannot read properties of (?:undefined|null) \(reading '[\w$]+'\)$/)?.[0]
        : undefined;
      console.error('[Conferência de faturas] Falha interna', process.env.NODE_ENV === 'production'
        ? { code: code || 'unexpected' }
        : { code: code || 'unexpected', name, message: e instanceof Error ? e.message : String(e) });
      return res.status(500).json({ error: { code: 'internal_error', message: 'Não foi possível concluir a operação. Tente novamente.',
        ...(process.env.NODE_ENV === 'production' ? {} : { diagnostic: { name, ...(code ? { code } : {}), ...(propertyAccess ? { message: propertyAccess } : {}) } }) } });
    }
  };
}
export function requireMethod(req: NextApiRequest, res: NextApiResponse, method: string) {
  if (req.method !== method) { res.setHeader('Allow', method); throw new AuditError(405, 'method_not_allowed', 'Método não permitido.'); }
}
