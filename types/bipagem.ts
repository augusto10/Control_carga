export type ItemBipagem = {
  produtoId: string;
  codigo: string | null;
  codigoBarras: string | null;
  // Todos os códigos físicos aceitos na bipagem: EAN/GTIN e código de caixa
  // fechada vindos do catálogo Santri, além do CODIGO_BARRAS do pedido.
  codigosBarras?: string[];
  // Código de barras do produto (EAN da embalagem) vindo do catálogo Santri.
  // Exibido na listagem/modal; o código da caixa fechada fica apenas em
  // codigosBarras para o matching da leitura.
  codigoBarrasProduto?: string | null;
  // Foto do produto no catálogo Santri, para conferência visual na bipagem.
  imagemUrl?: string | null;
  // Código administrativo do produto no catálogo Santri.
  codigoAdm?: string | null;
  // Saldo físico em estoque (Santri) exibido na modal de bipagem.
  quantidadeEstoque?: number | null;
  // Marca do produto no catálogo Santri, exibida na modal de bipagem.
  marca?: string | null;
  // Código de barras da caixa fechada (catálogo), exibido na modal de bipagem.
  codigoBarrasCaixaFechada?: string | null;
  quantidadeCaixaFechada?: number | null;
  nome: string;
  quantidadePedida: number;
  // Quantidade efetivamente separada (ERP QUANTIDADE_BAIXADA). Na conferência,
  // quando presente, é a meta de bipagem; na separação permanece undefined.
  quantidadeSeparada?: number;
  quantidadeBipada: number;
};

export type ResumoPedidoBipagem = {
  pedidoId: number;
  clienteNome: string | null;
  nomeFantasia: string | null;
  localNome: string | null;
  valorPedido: number | null;
  dataHoraRecebimento: string | null;
  // Nome do separador que executou a separação (ERP separacoes[].FUNCIONARIO_SEPARACAO_NOME).
  funcionarioSeparacaoNome?: string | null;
};
