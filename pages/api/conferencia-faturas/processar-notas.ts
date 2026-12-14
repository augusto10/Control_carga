import type { NextApiRequest, NextApiResponse } from 'next';
import { processFreightNoteQueue } from '@/lib/conferencia-faturas/note-worker';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).end();
  if (!process.env.API_EXTERNA_USERNAME || !process.env.API_EXTERNA_PASSWORD) return res.status(503).json({ error: 'Credenciais Santri ausentes.' });
  try { return res.json(await processFreightNoteQueue()); }
  catch { return res.status(503).json({ error: 'Processamento indisponivel; pendencias preservadas.' }); }
}
