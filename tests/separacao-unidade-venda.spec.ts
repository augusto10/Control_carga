import assert from 'node:assert/strict';
import { mapSantriProductToEtiqueta } from '@/services/santri-products';
import { aplicarCodigosCatalogo, enriquecerItensComCodigosCatalogo } from '@/lib/bipagem-catalogo';
import type { ItemBipagem } from '@/types/bipagem';

async function main() {
  const produto = mapSantriProductToEtiqueta({
    produto: { PRODUTO_ID: 123, UNIDADE_VENDA: 'PCT', NOME_VENDA: 'Produto de teste' },
  }, '123');
  assert.equal(produto.unidadeVenda, 'PCT');

  const item: ItemBipagem = {
    produtoId: '123', codigo: null, codigoBarras: null, nome: 'Produto de teste',
    quantidadePedida: 2, quantidadeBipada: 0, unidadeVenda: 'UN',
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(produto), { status: 200 });
  try {
    const enriquecimento = await enriquecerItensComCodigosCatalogo([item]);
    assert.equal(aplicarCodigosCatalogo([item], enriquecimento)[0].unidadeVenda, 'PCT');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
