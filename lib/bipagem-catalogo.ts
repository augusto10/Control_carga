import type { ItemBipagem } from '@/types/bipagem';

type ProdutoCatalogo = {
  codigoBarras?: string | null;
  codigoBarrasCaixaFechada?: string | null;
  imagemUrl?: string | null;
  codigoAdm?: string | null;
  quantidadeEstoque?: number | null;
  marca?: string | null;
};

export type EnriquecimentoProduto = {
  codigosBarras: string[];
  codigoBarrasProduto: string | null;
  codigoBarrasCaixaFechada: string | null;
  imagemUrl: string | null;
  codigoAdm: string | null;
  quantidadeEstoque: number | null;
  marca: string | null;
};

function adicionarCodigo(codigos: Set<string>, valor: unknown) {
  if (typeof valor === 'string' && valor.trim()) codigos.add(valor.trim());
}

// Busca no catálogo Santri (/api/etiquetas/produto/{id}) os códigos de barras
// físicos de cada produto (EAN/GTIN da embalagem e da caixa fechada) e os
// agrega em item.codigosBarras. O CODIGO_BARRAS que vem em itens_separacoes
// não é o código impresso na embalagem — por isso o enriquecimento.
// Falhas por produto são ignoradas: o item mantém os códigos do pedido.
export async function enriquecerItensComCodigosCatalogo(
  itens: ItemBipagem[],
): Promise<Map<string, EnriquecimentoProduto>> {
  const resultado = new Map<string, EnriquecimentoProduto>();

  await Promise.all(
    itens.map(async (item) => {
      const codigos = new Set<string>(item.codigosBarras ?? []);
      adicionarCodigo(codigos, item.codigoBarras);
      let codigoBarrasProduto = item.codigoBarrasProduto ?? null;
      let imagemUrl = item.imagemUrl ?? null;
      let codigoAdm = item.codigoAdm ?? null;
      let quantidadeEstoque = item.quantidadeEstoque ?? null;
      let marca = item.marca ?? null;
      let codigoBarrasCaixaFechada = item.codigoBarrasCaixaFechada ?? null;

      try {
        // A tela de bipagem aguarda este enriquecimento — sem timeout uma
        // resposta pendurada travaria o carregamento inteiro.
        const response = await fetch(
          `/api/etiquetas/produto/${encodeURIComponent(item.produtoId)}`,
          {
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(10_000),
          },
        );
        if (response.ok) {
          const produto = (await response.json()) as ProdutoCatalogo;
          adicionarCodigo(codigos, produto.codigoBarras);
          adicionarCodigo(codigos, produto.codigoBarrasCaixaFechada);
          if (typeof produto.codigoBarras === 'string' && produto.codigoBarras.trim()) {
            codigoBarrasProduto = produto.codigoBarras.trim();
          }
          if (typeof produto.imagemUrl === 'string' && produto.imagemUrl.trim()) {
            imagemUrl = produto.imagemUrl.trim();
          }
          if (typeof produto.codigoAdm === 'string' && produto.codigoAdm.trim()) {
            codigoAdm = produto.codigoAdm.trim();
          }
          if (typeof produto.quantidadeEstoque === 'number' && Number.isFinite(produto.quantidadeEstoque)) {
            quantidadeEstoque = produto.quantidadeEstoque;
          }
          if (typeof produto.marca === 'string' && produto.marca.trim()) {
            marca = produto.marca.trim();
          }
          if (typeof produto.codigoBarrasCaixaFechada === 'string' && produto.codigoBarrasCaixaFechada.trim()) {
            codigoBarrasCaixaFechada = produto.codigoBarrasCaixaFechada.trim();
          }
        }
      } catch {
        // catálogo indisponível: mantém apenas os códigos vindos do pedido
      }

      resultado.set(item.produtoId, {
        codigosBarras: Array.from(codigos),
        codigoBarrasProduto,
        imagemUrl,
        codigoAdm,
        quantidadeEstoque,
        marca,
        codigoBarrasCaixaFechada,
      });
    }),
  );

  return resultado;
}

// Aplica o resultado do enriquecimento preservando a quantidadeBipada atual
// (o operador pode ter bipado enquanto o catálogo ainda carregava).
export function aplicarCodigosCatalogo(
  itens: ItemBipagem[],
  enriquecimento: Map<string, EnriquecimentoProduto>,
): ItemBipagem[] {
  return itens.map((item) => {
    const dados = enriquecimento.get(item.produtoId);
    return dados
      ? {
          ...item,
          codigosBarras: dados.codigosBarras,
          codigoBarrasProduto: dados.codigoBarrasProduto,
          imagemUrl: dados.imagemUrl,
          codigoAdm: dados.codigoAdm,
          quantidadeEstoque: dados.quantidadeEstoque,
          marca: dados.marca,
          codigoBarrasCaixaFechada: dados.codigoBarrasCaixaFechada,
        }
      : item;
  });
}
