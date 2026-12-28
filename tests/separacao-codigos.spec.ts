import assert from 'node:assert/strict';
import { mapSantriProductToEtiqueta } from '@/services/santri-products';
import { admCorrespondeAoItem, aplicarCodigosCatalogo, codigoBarrasParaExibicao, enriquecerItensComCodigosCatalogo } from '@/lib/bipagem-catalogo';
import type { ItemBipagem } from '@/types/bipagem';

const produtoSemPrincipal = mapSantriProductToEtiqueta({
  produto: { PRODUTO_ID: 38662, NOME_VENDA: 'Produto de teste' },
  multiplos: [{ EMPRESA_ID: 1, MULTIPLO_VENDA: 10 }],
  codigos_auxiliares: [
    { CODIGO_BARRAS: '17896619427587', QUANTIDADE_CAIXA_FECHADA: 200 },
    { CODIGO_BARRAS: '27896619427584', QUANTIDADE_CAIXA_FECHADA: 10 },
  ],
}, '38662');
const produtoComPrincipal = mapSantriProductToEtiqueta({
  produto: { PRODUTO_ID: 38662, CODIGO_BARRAS: '7896619427580', MULTIPLO_VENDA_WEB: 1,
    codigos_barras: [{ CODIGO_BARRAS: '7896619427580' }, { CODIGO_BARRAS: '7896619427597' }] },
  multiplos: [{ EMPRESA_ID: 1, MULTIPLO_VENDA: 10 }],
  codigos_auxiliares: [
    { CODIGO_BARRAS: '17896619427587', QUANTIDADE_CAIXA_FECHADA: 200 },
    { CODIGO_BARRAS: '27896619427584', QUANTIDADE_CAIXA_FECHADA: 10 },
  ],
}, '38662');

assert.equal(produtoSemPrincipal.codigoBarrasPrincipal, null);
assert.equal(produtoSemPrincipal.codigoBarrasCaixaFechada, '27896619427584');
assert.equal(produtoSemPrincipal.quantidadeCaixaFechada, 10);
assert.deepEqual(produtoComPrincipal.codigosBarrasProduto, ['7896619427580', '7896619427597']);

const item: ItemBipagem = {
  produtoId: '38662', codigoAdm: '38662', codigo: null, codigoBarras: 'codigo-do-pedido',
  nome: 'Produto de teste', quantidadePedida: 10, quantidadeBipada: 0,
};
assert.equal(admCorrespondeAoItem(item, '38.662'), true);
assert.equal(admCorrespondeAoItem(item, '38.663'), false);

async function verificarExibicao() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(produtoSemPrincipal), { status: 200 });
  try {
    const enriquecimento = await enriquecerItensComCodigosCatalogo([item]);
    const [enriquecido] = aplicarCodigosCatalogo([item], enriquecimento);
    assert.deepEqual(codigoBarrasParaExibicao(enriquecido), {
      codigo: '27896619427584', quantidadeCaixa: 10,
    });
    assert.deepEqual(codigoBarrasParaExibicao({ ...enriquecido, codigoBarrasProduto: '7896619427580' }), {
      codigo: '27896619427584', quantidadeCaixa: 10,
    });
    assert.deepEqual(codigoBarrasParaExibicao({ ...enriquecido, codigoBarrasProduto: '7896619427580', caixaMultiploValidada: false }), {
      codigo: '7896619427580', quantidadeCaixa: null,
    });
    assert.deepEqual(codigoBarrasParaExibicao({ ...enriquecido, caixaMultiploValidada: false }), {
      codigo: 'codigo-do-pedido', quantidadeCaixa: null,
    });

    globalThis.fetch = async () => new Response(JSON.stringify(produtoComPrincipal), { status: 200 });
    const comPrincipal = aplicarCodigosCatalogo([item], await enriquecerItensComCodigosCatalogo([item]))[0];
    assert.deepEqual(codigoBarrasParaExibicao(comPrincipal), {
      codigo: '27896619427584', quantidadeCaixa: 10,
    });
    for (const codigo of ['7896619427580', '7896619427597', '17896619427587', '27896619427584']) {
      assert.ok(comPrincipal.codigosBarras?.includes(codigo), `Scanner deve reconhecer ${codigo}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
}

verificarExibicao().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
