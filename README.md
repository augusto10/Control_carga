# Controle de Carga Web

## Produtos das etiquetas

A busca de etiquetas por marca usa o snapshot local em `src/data/products-maxima.json` e as fotos em `public/products/erp`. Assim, a consulta da tela nao depende da disponibilidade da API do ERP.

Os produtos ERP 38731, 38724, 38725, 38735 e 38734 sao excecoes a validacao de precos para continuarem disponiveis para etiquetas; permanecem sujeitos aos demais criterios de sincronizacao.

O workflow `.github/workflows/sync-label-products.yml` executa a sincronizacao incremental todos os dias as 02h17 (horario de Brasilia; 05h17 UTC) e tambem pode ser iniciado manualmente pelo GitHub Actions. Configure no repositorio os secrets `ERP_API_USERNAME` e `ERP_API_PASSWORD`; a variavel opcional `ERP_API_URL` permite trocar o endereco padrao da API.

Para atualizar localmente:

```bash
npm run sync:label-products
```

## Painel de controle de pedidos

O painel `/paineis/controle-pedidos` abre sem login nem token. A API do dashboard tambem e publica para carregar os indicadores. A consulta SSW usada pelo painel e publica apenas no modo `sswOnly=1`; o detalhe completo do pedido continua exigindo uma sessao autenticada.

Sistema web para controle de carga e notas fiscais com leitura de código de barras.

## Funcionalidades

- Leitura de notas fiscais via código de barras
- Controle de cargas com múltiplas notas fiscais
- Geração de manifestos em PDF
- Banco de dados PostgreSQL
- Interface moderna e responsiva

## Tecnologias

- Next.js
- TypeScript
- Material-UI
- Prisma
- PostgreSQL
- ZXing-js
- Vercel

## Requisitos

- Node.js 18+
- PostgreSQL
- npm ou yarn

## Instalação

1. Clone o repositório:
```bash
git clone https://github.com/seu-usuario/controle-carga-web.git
cd controle-carga-web
```

2. Instale as dependências:
```bash
npm install
```

3. Configure o banco de dados:
- Crie um banco PostgreSQL
- Copie o arquivo `.env.example` para `.env`
- Atualize as variáveis de ambiente

4. Execute as migrações:
```bash
npx prisma migrate dev
```

5. Inicie o servidor de desenvolvimento:
```bash
npm run dev
```

## Deploy

O projeto está configurado para deploy no Vercel. Para deploy:

1. Crie uma conta no Vercel
2. Conecte seu repositório
3. Configure as variáveis de ambiente
4. Faça o deploy

## Uso

1. Acesse o sistema através do navegador
2. Clique em "Novo Controle" para criar um novo registro
3. Use o scanner de código de barras para adicionar notas fiscais
4. Gere manifestos em PDF quando necessário
