import assert from 'node:assert/strict';
import { trackingPorRemetente } from '../services/sswClient';
import { hasSswDeliveredOccurrence, isSswOccurrenceDelivered } from '../services/sswTracking';

const occurrence = (
  ocorrencia: string,
  descricao: string | null = null
) => ({
  dataHora: null,
  dataHoraEfetiva: null,
  cidade: null,
  filial: null,
  dominio: 'ACC',
  tipo: 'Informativo',
  ocorrencia,
  descricao,
  ocorrenciaSsw: null,
  usuario: null,
  detalhe: null,
  documentos: null,
  conferentes: null,
  imagem: null,
  imagemUrl: null,
});

assert.equal(
  isSswOccurrenceDelivered(occurrence('ENTREGUE (SSWMOBILE)')),
  true
);

assert.equal(
  isSswOccurrenceDelivered(occurrence('Pedido não entregue', 'Destinatário ausente')),
  false
);

assert.equal(
  isSswOccurrenceDelivered(occurrence('Comprovante de entrega anexado ao CTRC', 'Entrega realizada em 05/10/26')),
  true
);

assert.equal(
  hasSswDeliveredOccurrence([
    occurrence('Saída para entrega'),
    occurrence('ENTREGUE (SSWMOBILE)'),
    occurrence('PDF da NFS-e importado (usando dados do arquivo)'),
  ]),
  true
);

assert.equal(
  hasSswDeliveredOccurrence([
    occurrence('Saída para entrega'),
    occurrence('PDF da NFS-e importado (usando dados do arquivo)'),
  ]),
  false
);

console.log('Detecção de ocorrências de entrega SSW: 5 verificações passaram.');

async function testTrackingPorRemetente(): Promise<void> {
  const originalFetch = globalThis.fetch;
  const originalCnpj = process.env.SSW_TRACKING_CNPJ;
  const originalTrackingPassword = process.env.SSW_TRACKING_PASSWORD;
  const originalAccertPassword = process.env.SSW_ACCERT_PASSWORD;
  const requests: Array<{ url: string; init?: RequestInit }> = [];

  process.env.SSW_TRACKING_CNPJ = '28.867.081/0001-40';
  process.env.SSW_TRACKING_PASSWORD = '';
  process.env.SSW_ACCERT_PASSWORD = 'password-from-env';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), init });
    return new Response(JSON.stringify({ success: true, tracking: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const key = '1'.repeat(44);
    await trackingPorRemetente(key);

    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://ssw.inf.br/api/tracking');
    assert.equal(requests[0].init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(requests[0].init?.body)), {
      cnpj: '28867081000140',
      chave_nfe: key,
    });

    process.env.SSW_TRACKING_PASSWORD = 'tracking-password';
    await trackingPorRemetente(key);
    assert.equal(
      JSON.parse(String(requests[1].init?.body)).senha,
      'tracking-password'
    );

    process.env.SSW_TRACKING_PASSWORD = '';
    process.env.SSW_ACCERT_PASSWORD = '';
    await trackingPorRemetente(key);
    assert.equal('senha' in JSON.parse(String(requests[2].init?.body)), false);

    process.env.SSW_TRACKING_CNPJ = 'invalid';
    await assert.rejects(trackingPorRemetente(key), /CNPJ remetente/);

    process.env.SSW_TRACKING_CNPJ = '28867081000140';
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ success: false, message: 'untrusted response text' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
    await assert.rejects(trackingPorRemetente(key), /não confirmou/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCnpj === undefined) delete process.env.SSW_TRACKING_CNPJ;
    else process.env.SSW_TRACKING_CNPJ = originalCnpj;
    if (originalTrackingPassword === undefined) delete process.env.SSW_TRACKING_PASSWORD;
    else process.env.SSW_TRACKING_PASSWORD = originalTrackingPassword;
    if (originalAccertPassword === undefined) delete process.env.SSW_ACCERT_PASSWORD;
    else process.env.SSW_ACCERT_PASSWORD = originalAccertPassword;
  }
}

void testTrackingPorRemetente()
  .then(() => {
    console.log('Integração SSW por remetente: 5 verificações passaram.');
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
