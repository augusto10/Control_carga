# Revisão visual do projeto

O visual da referência foi aplicado ao tema global das 62 páginas, aos componentes compartilhados e às telas com estilos próprios. Inclui login, painel público, cadastros, materiais, auditoria, gamificação, relatórios e as telas de geração de etiquetas.

Menu azul-marinho, destaques em azul, fundo claro, painéis brancos, formulários e tabelas consistentes. Cores de estados operacionais foram preservadas. Templates de impressão, códigos de barras, APIs, consultas e regras de acesso não foram alterados.

## Conferência

- 294 eventos de interface preservados nos 35 arquivos TSX alterados, comparados com HEAD.
- Lint dos arquivos alterados: zero erros; 221 avisos.
- TypeScript comparado com HEAD: 80 diagnósticos antes e depois, sem novos diagnósticos. A análise exclui cópias temporárias e backups.
- Prévia no Chrome: login e cadastro em 1440 px e 390 px, relatórios em 1440 px; sem erros de execução ou transbordamento horizontal.
- As capturas usam respostas simuladas somente no navegador de revisão. Não acessam dados reais nem modificam autenticação da aplicação.

## Prévias

- [Cadastro no desktop](../../../tmp/visual-system-preview/cadastro-desktop.png)
- [Cadastro no celular](../../../tmp/visual-system-preview/cadastro-mobile.png)
- [Relatórios](../../../tmp/visual-system-preview/relatorios-desktop.png)
- [Resultados do navegador](../../../tmp/visual-system-preview/checks.json)

## Execução local

```powershell
$env:CONTROL_CARGA_PREVIEW = '1'
npm run dev -- -H 127.0.0.1 -p 3016
```

A variável separa o cache da prévia em `.next-visual-preview`, ignorado pelo Git. Sem essa variável, o projeto continua usando `.next`. A prévia está em http://127.0.0.1:3016/login e exige o login habitual para acessar as telas internas.

Nenhuma publicação, push ou alteração no banco foi executada.

## Cards e gráficos da Conferência de Faturas

Os quatro indicadores agora usam fundos azul-marinho e azul, ícones e números grandes, conforme a referência. Valores grandes aparecem abreviados; o valor completo permanece disponível no título e no rótulo acessível.

Na aba Gráficos, a evolução mensal aparece em colunas e a participação por transportadora em rosca, com percentual central e legenda. Os comparativos por tipo de frete e diferenças continuam em barras horizontais. A participação é calculada sobre o valor cobrado, sem apresentar métricas de entrega que não existem na conferência.

Os 39 eventos da página foram preservados. A checagem TypeScript da página e dos novos componentes passou; o lint não apresentou erros, com três avisos anteriores na página. A revisão no navegador usou dados simulados e também conferiu os estados vazio e com valores negativos; valores negativos por transportadora usam barras para preservar o sinal.

- [Cards e gráficos no desktop](../../../tmp/freight-visual-preview/cards-charts-desktop.png)
- [Gráficos no celular](../../../tmp/freight-visual-preview/charts-mobile.png)
- [Verificação no navegador](../../../tmp/freight-visual-preview/checks.json)
