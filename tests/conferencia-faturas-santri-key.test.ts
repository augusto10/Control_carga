import assert from 'node:assert/strict';
import { apiExternaService } from '../services/api-externa';

async function main() {
  const service = apiExternaService as any;
  service.ensureAuthenticated = async () => true;
  const key = '1'.repeat(44);
  const paths: string[] = [];
  service.apiInstance = { get: async (path: string) => {
    paths.push(path);
    if (path === `/api/v1/notas-fiscais/identificacao-nfe/${key}`) {
      return { status: 200, data: { NUMERO_NOTA: 123, IDENTIFICACAO_NFE: key } };
    }
    return { status: 404, data: null };
  } };
  const note = await service.consultarNotaParaConferencia({ number: '123', series: null, issuer: null, key }, 'teste', 'teste');
  assert.equal(note?.NUMERO_NOTA, 123, 'chave de acesso NF-e deve consultar identificação NF-e, não a chave de importação');
  assert.deepEqual(paths, [`/api/v1/notas-fiscais/identificacao-nfe/${key}`]);
  console.log('Santri: consulta pela chave de acesso NF-e usa a rota correta.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
