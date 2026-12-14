import assert from 'node:assert/strict';
import { parseSswIssuedInvoices, SswWebhookError } from '../lib/conferencia-faturas/ssw-webhook';
import type { Carrier } from '../lib/conferencia-faturas/types';

const payload = {
  DetalheFatura: [{
    cnpj: '11137051011978',
    cnpjSacado: '28867081000140',
    numeroDaFatura: '60190',
    dataEmissaoDaFatura: '20220321',
    dataVencimento: '20220603',
    valorTotalDosCtrcDaFatura: '142.19',
    ctrc: [
      { ctrcSerie: 'POT', ctrcNumero: '00021279', ctrcSerieCte: '001', ctrcNumeroCte: '00021244', ctrcValorFrete: '27.35', ctrcTipoDocumento: 'NORMAL',
        notasFiscais: [{ serieNF: '2', numeroNF: '3964169', chaveNF: '1'.repeat(44) }] },
      { ctrcSerie: 'POT', ctrcNumero: '00021280', ctrcSerieCte: '001', ctrcNumeroCte: '00021245', ctrcValorFrete: '54.84', ctrcTipoDocumento: 'REENTREGA', notasFiscais: [] },
      { ctrcSerie: 'POT', ctrcNumero: '00021281', ctrcSerieCte: '001', ctrcNumeroCte: '00021246', ctrcValorFrete: '60.00', ctrcTipoDocumento: 'NORMAL', notasFiscais: [] },
    ],
  }],
};

const parsed = parseSswIssuedInvoices('ACCERT', payload);
assert.equal(parsed.length, 1);
assert.equal(parsed[0].preview.documents.length, 3);
assert.equal(parsed[0].preview.documents[0].ctrc, 'POT-00021279');
assert.equal(parsed[0].preview.documents[0].amountCents, 2735);
assert.equal(parsed[0].preview.documents[0].emissionDate, null, 'não inventar a emissão do CTRC com a data de emissão da fatura');
assert.equal(parsed[0].preview.documents[0].refs[0].key, '1'.repeat(44));
assert.equal(parsed[0].preview.documents[0].source.invoiceEmissionDate, '2022-03-21');
assert.throws(() => parseSswIssuedInvoices('ACCERT', {
  DetalheFatura: [{ ...payload.DetalheFatura[0], valorTotalDosCtrcDaFatura: '142.20' }],
}), (error: unknown) => error instanceof SswWebhookError && error.code === 'ssw_invoice_total_mismatch');

function mock(path: string, exports: unknown) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
}

let commits = 0;
mock('../lib/conferencia-faturas/repository', {
  commitImport: async (preview: { filename: string; documents: unknown[] }, actor: string, replace: boolean) => {
    const carrier = actor.replace('ssw-webhook:', '');
    assert.equal(preview.filename, `SSW-${carrier}-webhook.json`);
    assert.equal(preview.documents.length, 3);
    assert.equal(replace, false);
    commits++;
    return { created: 3 };
  },
});
process.env.SSW_FATURAS_WEBHOOK_ACCERT_USERNAME = 'webhook-user';
process.env.SSW_FATURAS_WEBHOOK_ACCERT_PASSWORD = 'webhook-password';
const handler = require('../pages/api/conferencia-faturas/webhook/ssw/[carrier]').default;

async function request(carrier: Carrier, method: string, authorization?: string, body: unknown = payload) {
  const result: { status: number; body?: any; headers: Record<string, string> } = { status: 200, headers: {} };
  const res: any = {
    setHeader(name: string, value: string) { result.headers[name] = value; return res; },
    status(code: number) { result.status = code; return res; },
    json(value: unknown) { result.body = value; return res; },
  };
  await handler({ method, query: { carrier }, headers: { authorization }, body }, res);
  return result;
}

async function main() {
  const carriers: Carrier[] = ['ACCERT', 'EXPRESSO_GOIAS', 'ZANUELLO', 'DETAFRA'];
  for (const carrier of carriers) {
    const username = `webhook-${carrier.toLowerCase()}`, password = `secret-${carrier.toLowerCase()}`;
    process.env[`SSW_FATURAS_WEBHOOK_${carrier}_USERNAME`] = username;
    process.env[`SSW_FATURAS_WEBHOOK_${carrier}_PASSWORD`] = password;
    const auth = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
    const success = await request(carrier, 'POST', auth);
    assert.equal(success.status, 200);
    assert.equal(success.body[0].retorno.codigo, 200);
    assert.equal(success.body[0].retorno.numeroFatura, '60190');
  }
  assert.equal(commits, carriers.length);

  const unauthorized = await request('ACCERT', 'POST', 'Basic dXNlcjpiYWQ=');
  assert.equal(unauthorized.status, 401);
  assert.equal(commits, carriers.length);

  const wrongMethod = await request('ACCERT', 'GET');
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.Allow, 'POST');
  console.log('SSW webhook: normalização da fatura oficial, autenticação Basic e ACK do SSW OK');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
