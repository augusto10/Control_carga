import type { ItemBipagem } from '@/types/bipagem';

type ProdutoCatalogo = {
  unidadeVenda?: string | null;
  codigosCaixa?: Array<{ codigo: string; quantidade: number }>;
  codigoBarras?: string | null;
  codigoBarrasCaixaFechada?: string | null;
  quantidadeCaixaFechada?: number | null;
  imagemUrl?: string | null;
  codigoAdm?: string | null;
  quantidadeEstoque?: number | null;
  marca?: string | null;
  enderecoEstoque?: string | null;
};

export type EnriquecimentoProduto = {
  unidadeVenda: string | null;
  codigosCaixa: Array<{ codigo: string; quantidade: number }>;
  codigosBarras: string[];
  codigoBarrasProduto: string | null;
  codigoBarrasCaixaFechada: string | null;
  quantidadeCaixaFechada: number | null;
  imagemUrl: string | null;
  codigoAdm: string | null;
  quantidadeEstoque: number | null;
  marca: string | null;
  enderecoEstoque: string | null;
};

function adicionarCodigo(codigos: Set<string>, valor: unknown) {
  if (typeof valor === 'string' && valor.trim()) codigos.add(valor.trim());
}

// Busca no catálogo Santri (/api/etiquetas/produto/{id}) os dados de produto
// usados na bipagem: códigos de barras físicos (EAN/GTIN da embalagem e da
// caixa fechada), foto, marca, estoque e o endereço fino de retirada
// (enderecos_estoque do /completo — fonte única, sem fallback).
// O CODIGO_BARRAS que vem em itens_separacoes não é o código impresso na
// embalagem — por isso o enriquecimento.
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
      let codigosCaixa = item.codigosCaixa ?? [];
      let quantidadeCaixaFechada = item.quantidadeCaixaFechada ?? null;
      let enderecoEstoque = item.enderecoEstoque ?? null;
      let unidadeVenda = item.unidadeVenda ?? null;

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
          if (typeof produto.unidadeVenda === 'string' && produto.unidadeVenda.trim()) {
            unidadeVenda = produto.unidadeVenda.trim();
          }
          codigosCaixa = Array.isArray(produto.codigosCaixa) ? produto.codigosCaixa : [];
          codigosCaixa.forEach((caixa) => adicionarCodigo(codigos, caixa.codigo));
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
          if (typeof produto.quantidadeCaixaFechada === 'number' && Number.isFinite(produto.quantidadeCaixaFechada)) {
            quantidadeCaixaFechada = produto.quantidadeCaixaFechada;
          }
          if (typeof produto.enderecoEstoque === 'string' && produto.enderecoEstoque.trim()) {
            enderecoEstoque = produto.enderecoEstoque.trim();
          }
        }
      } catch {
        // catálogo indisponível: mantém apenas os códigos vindos do pedido
      }

      resultado.set(item.produtoId, {
        unidadeVenda,
        codigosBarras: Array.from(codigos),
        codigoBarrasProduto,
        imagemUrl,
        codigoAdm,
        quantidadeEstoque,
        marca,
        codigoBarrasCaixaFechada,
        codigosCaixa,
        quantidadeCaixaFechada,
        enderecoEstoque,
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
          unidadeVenda: dados.unidadeVenda,
          codigosBarras: dados.codigosBarras,
          codigoBarrasProduto: dados.codigoBarrasProduto,
          imagemUrl: dados.imagemUrl,
          codigoAdm: dados.codigoAdm,
          quantidadeEstoque: dados.quantidadeEstoque,
          marca: dados.marca,
          codigoBarrasCaixaFechada: dados.codigoBarrasCaixaFechada,
          codigosCaixa: dados.codigosCaixa,
          quantidadeCaixaFechada: dados.quantidadeCaixaFechada,
          enderecoEstoque: dados.enderecoEstoque,
        }
      : item;
  });
}
