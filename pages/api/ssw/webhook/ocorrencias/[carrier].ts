import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { CARRIERS } from '@/lib/conferencia-faturas/types';

export const config = { api: { bodyParser: { sizeLimit: '12mb' } } };

const scalar = z.union([z.string(), z.number()]);
const payloadSchema = z.object({
  cnpjTransportadora: scalar,
  cnpjPagador: scalar,
  nf: z.object({ numeroNFe: scalar, chaveNFe: scalar.optional() }).passthrough(),
  cte: z.object({ numeroCTe: scalar.optional(), chaveCTe: scalar.optional() }).passthrough().optional(),
  ocorrencia: z.object({
    dataHoraEvento: z.string(),
    codigo: scalar,
    descricao: z.string().min(1),
    nomeRecebedor: z.string().optional(),
    docRecebedor: scalar.optional(),
    linkComprovante: z.string().optional(),
    imagemComprovante: z.string().optional(),
  }).passthrough(),
}).passthrough();

function digits(value: unknown) { return String(value ?? '').replace(/\D/g, ''); }
function value(value: unknown) { return String(value ?? '').trim(); }
function eventDate(input: string): Date | null {
  const match = input.match(/^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!match) return null;
  const calendar = new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])));
  if (calendar.getUTCFullYear() !== Number(match[3]) || calendar.getUTCMonth() + 1 !== Number(match[2]) || calendar.getUTCDate() !== Number(match[1])) return null;
  if (Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59) return null;
  const date = new Date(`${match[3]}-${match[2]}-${match[1]}T${match[4]}:${match[5]}:${match[6]}-03:00`);
  return Number.isFinite(date.getTime()) ? date : null;
}
function ack(code: number, description: string, note = '', order = '') {
  return { retorno: { codigo: code, descricao: description, numeroNFe: note, pedido: order, dataHora: new Date().toISOString(), protocolo: randomUUID() } };
}
function equal(a: string, b: string) {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  const carrier = z.enum(CARRIERS).safeParse(req.query.carrier);
  if (!carrier.success) return res.status(404).json([ack(404, 'Transportadora desconhecida.')]);
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json([ack(405, 'Metodo nao permitido.')]);
  }
  const prefix = `SSW_OCORRENCIAS_WEBHOOK_${carrier.data}`;
  const username = process.env[`${prefix}_USERNAME`];
  const password = process.env[`${prefix}_PASSWORD`];
  const expectedCarrierCnpj = digits(process.env[`${prefix}_CNPJ_TRANSPORTADORA`]);
  if (!username || !password || expectedCarrierCnpj.length !== 14) {
    return res.status(503).json([ack(503, 'Recebimento nao configurado.')]);
  }
  const encoded = req.headers.authorization?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/)?.[1];
  const decoded = encoded ? Buffer.from(encoded, 'base64') : null;
  const auth = decoded && decoded.toString('base64') === encoded ? decoded.toString('utf8') : '';
  const colon = auth.indexOf(':');
  if (colon < 1 || !equal(auth.slice(0, colon), username) || !equal(auth.slice(colon + 1), password)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="SSW occurrences"');
    return res.status(401).json([ack(401, 'Nao autorizado.')]);
  }
  const parsed = payloadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json([ack(400, 'Ocorrencia invalida.')]);
  const event = parsed.data;
  const note = digits(event.nf.numeroNFe);
  const nfeKey = digits(event.nf.chaveNFe);
  const cteKey = digits(event.cte?.chaveCTe);
  const cnpjCarrier = digits(event.cnpjTransportadora);
  const cnpjPayer = digits(event.cnpjPagador);
  const date = eventDate(event.ocorrencia.dataHoraEvento);
  if (!date || !note || cnpjCarrier !== expectedCarrierCnpj || cnpjPayer.length !== 14 || (nfeKey && nfeKey.length !== 44) || (cteKey && cteKey.length !== 44)) {
    return res.status(400).json([ack(400, 'Identificadores ou data invalidos.', note)]);
  }
  const identity = [carrier.data, cnpjCarrier, nfeKey || note, cteKey || value(event.cte?.numeroCTe), value(event.ocorrencia.codigo), date.toISOString()];
  const eventKey = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  const { imagemComprovante: _image, ...occurrenceWithoutImage } = event.ocorrencia;
  const data = {
    carrier: carrier.data,
    chaveNfe: nfeKey || null,
    numeroNfe: note,
    chaveCte: cteKey || null,
    numeroCte: value(event.cte?.numeroCTe) || null,
    cnpjPagador: cnpjPayer,
    cnpjTransportadora: cnpjCarrier,
    codigo: value(event.ocorrencia.codigo),
    descricao: event.ocorrencia.descricao,
    dataHoraEvento: date,
    nomeRecebedor: event.ocorrencia.nomeRecebedor || null,
    docRecebedor: value(event.ocorrencia.docRecebedor) || null,
    linkComprovante: event.ocorrencia.linkComprovante || null,
    imagemComprovante: event.ocorrencia.imagemComprovante || null,
    payload: { ...event, ocorrencia: occurrenceWithoutImage } as Prisma.InputJsonValue,
  };
  try {
    await prisma.sswOcorrenciaRecebida.upsert({
      where: { eventKey },
      create: { ...data, eventKey },
      update: data,
    });
    return res.status(200).json([ack(200, 'OCORRENCIA PROCESSADA COM SUCESSO', note, value(event.nf.pedido))]);
  } catch (error) {
    console.error('[SSW ocorrencias] Falha ao gravar', { carrier: carrier.data, code: error instanceof Error && 'code' in error ? error.code : 'unexpected' });
    return res.status(500).json([ack(500, 'Falha ao gravar ocorrencia.', note)]);
  }
}
