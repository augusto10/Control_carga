import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { z } from 'zod';
import { CARRIERS } from '@/lib/conferencia-faturas/types';
import type { Carrier } from '@/lib/conferencia-faturas/types';
import type { ImportPreview } from '@/lib/conferencia-faturas/types';
import { AuditError } from '@/lib/conferencia-faturas/api';
import { commitImport } from '@/lib/conferencia-faturas/repository';
import { parseSswIssuedInvoices, SswWebhookError } from '@/lib/conferencia-faturas/ssw-webhook';

export const config = { api: { bodyParser: { sizeLimit: '12mb' } } };

type Ack = { retorno: { codigo: number; descricao: string; protocolo: string; numeroFatura: string } };

function acknowledgement(code: number, description: string, invoiceNumber: string): Ack {
  return { retorno: { codigo: code, descricao: description, protocolo: randomUUID(), numeroFatura: invoiceNumber } };
}

function equalSecret(actual: string, expected: string): boolean {
  const actualHash = createHash('sha256').update(actual).digest();
  const expectedHash = createHash('sha256').update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

function authorized(req: NextApiRequest, carrier: Carrier): 'ok' | 'unconfigured' | 'invalid' {
  const username = process.env[`SSW_FATURAS_WEBHOOK_${carrier}_USERNAME`]?.trim();
  const password = process.env[`SSW_FATURAS_WEBHOOK_${carrier}_PASSWORD`];
  if (!username || !password) return 'unconfigured';
  const match = req.headers.authorization?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/);
  if (!match) return 'invalid';
  const encoded = match[1];
  const decoded = Buffer.from(encoded, 'base64');
  if (decoded.toString('base64') !== encoded) return 'invalid';
  const value = decoded.toString('utf8'), separator = value.indexOf(':');
  if (separator < 1) return 'invalid';
  const suppliedUsername = value.slice(0, separator), suppliedPassword = value.slice(separator + 1);
  return equalSecret(suppliedUsername, username) && equalSecret(suppliedPassword, password) ? 'ok' : 'invalid';
}

export default async function sswInvoiceWebhook(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  const parsedCarrier = z.enum(CARRIERS).safeParse(req.query.carrier);
  if (!parsedCarrier.success) return res.status(404).json([acknowledgement(404, 'Transportadora não reconhecida.', '')]);
  const carrier = parsedCarrier.data;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json([acknowledgement(405, 'Método não permitido.', '')]);
  }
  const auth = authorized(req, carrier);
  if (auth === 'unconfigured') return res.status(503).json([acknowledgement(503, 'Recebimento SSW não configurado para esta transportadora.', '')]);
  if (auth === 'invalid') {
    res.setHeader('WWW-Authenticate', 'Basic realm="SSW invoices"');
    return res.status(401).json([acknowledgement(401, 'Não autorizado.', '')]);
  }

  let invoices: ReturnType<typeof parseSswIssuedInvoices>;
  try {
    invoices = parseSswIssuedInvoices(carrier, req.body);
  } catch (error) {
    if (error instanceof SswWebhookError) {
      return res.status(error.status).json([acknowledgement(error.status, error.message, error.invoiceNumber)]);
    }
    console.error('[Conferência de faturas] Falha inesperada ao interpretar payload SSW', { code: error instanceof Error && 'code' in error ? error.code : 'unexpected' });
    return res.status(500).json([acknowledgement(500, 'Falha interna ao interpretar as faturas recebidas.', '')]);
  }

  const documents = invoices.flatMap(item => item.preview.documents).sort((a, b) => a.id.localeCompare(b.id));
  const preview: ImportPreview = {
    filename: `SSW-${carrier}-webhook.json`,
    hash: createHash('sha256').update(JSON.stringify(documents)).digest('hex'),
    documents,
    warnings: [],
  };
  try {
    await commitImport(preview, `ssw-webhook:${carrier}`, false, {});
    return res.status(200).json(invoices.map(({ invoice }) => acknowledgement(200, '', invoice)));
  } catch (error) {
    let status = 500, description = 'Falha ao gravar as faturas. Tente novamente.';
    if (error instanceof AuditError) {
      status = error.status;
      description = error.message;
    } else if (error instanceof Error && 'code' in error && error.code === 'P2002') {
      status = 409;
      description = 'Documento já associado a outra fatura; revisar antes de importar.';
    } else {
      console.error('[Conferência de faturas] Falha ao gravar lote SSW', { carrier, code: error instanceof Error && 'code' in error ? error.code : 'unexpected' });
    }
    return res.status(status).json(invoices.map(({ invoice }) => acknowledgement(status, description, invoice)));
  }
}
