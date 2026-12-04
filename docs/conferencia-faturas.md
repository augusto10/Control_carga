# Conferência de faturas

## Diagnóstico das notas ERP em 03/12/2026

Consulta somente leitura confirmou 3.545 documentos: 293 com snapshots Santri e 3.252 com referências incompletas, sem snapshots Santri. Desses últimos, 3.249 nunca haviam sido consultados. Os resumos SSW trazem o número da NF, mas não série, emitente ou chave de acesso; esses documentos precisam dos identificadores na revisão ou de uma fonte detalhada antes de associar notas com segurança.

A autenticação ERP respondeu HTTP 200; uma consulta por número/série respondeu HTTP 500. Sem data de emissão da nota, a alternativa por data não pode ser usada. A consulta por chave de acesso foi corrigida para `/api/v1/notas-fiscais/identificacao-nfe/{chave}`: a rota `/chave/{chave}` recebe uma chave de importação, conforme o OpenAPI do ERP, e não a chave NF-e. A atualização manual agora usa o mesmo agrupamento e validação da importação e informa quantos documentos ficaram sem consulta por dados incompletos ou limite de notas. Nenhum registro foi alterado no banco durante o diagnóstico.

## Consulta direta SSW (27/11/2026)

A ação **Buscar faturas no SSW** usa a opção 104, Situação de Faturas, no mesmo portal TMS usado como alternativa pela dashboard. O endpoint de rastreamento da dashboard não contém os valores financeiros necessários. A busca consulta faturas liquidadas e em aberto pelo CNPJ sacado e período de emissão da fatura, depois consulta os CTRCs de cada fatura em uma requisição independente. O filtro principal da página continua sendo a emissão do transporte, emissão da nota ou vencimento; são datas diferentes do período de busca das faturas.

O acesso direto por HTTP encontra uma verificação do portal. Por isso, as consultas autenticadas são executadas dentro do navegador autorizado pelo usuário, sem ler, exportar ou reproduzir cookies ou tokens. No mesmo Windows em que o servidor Next executa, rode `node scripts/abrir-ssw-conferencia.cjs ACCERT EXPRESSO_GOIAS ZANUELLO`, conclua manualmente a entrada de cada transportadora e mantenha as janelas no Menu Principal. Cada transportadora abre em contexto separado. O conector usa somente o depurador local `127.0.0.1:9229`, valida o domínio em cada resposta e só consulta `/bin/ssw0183`. Se a sessão expirar, a página pede nova entrada, incluindo SMS/verificação. Não há solução automática de CAPTCHA.

`POST /api/conferencia-faturas/ssw` exige ADMIN, origem válida e período de até um ano. Sem `invoice`, retorna a lista; com `invoice`, lê e grava uma fatura. Confere o CNPJ sacado, número da fatura, duplicidade de CTRC e soma dos fretes contra o valor de transportes da fatura. A gravação é auditada e idempotente. Documentos existentes com conteúdo diferente geram conflito e são preservados para revisão, incluindo notas Santri e regras manuais. Falha em uma fatura é exibida sem apagar importações já concluídas.

O relatório resumido não contém UF, série e CNPJ emitente das notas. Esses campos ficam pendentes para revisão; não são inferidos do sacado nem do número isolado. Os valores e pesos das cobranças ficam disponíveis imediatamente. A Detafra precisa de conta própria configurada antes da consulta; Zanuello também requer sessão autenticada e tarifa própria para concluir o cálculo.

Validação real em produção, autorizada pelo usuário: entre agosto e novembro foram gravadas 14 faturas Accert (607 CTRCs, R$ 47.186,54) e 11 faturas Expresso Goiás (1.681 CTRCs, R$ 111.882,67), além dos 296 documentos históricos já existentes. A leitura repetida da fatura Accert 1380571 é usada para verificar idempotência. Nenhum pagamento, envio de e-mail ou alteração de dados no SSW é realizado.

## Acesso

Página `/relatorios/conferencia-faturas`, em **Relatórios e Análises → Conferência de Faturas**, disponível para ADMIN. As APIs usam a mesma sessão do sistema e exigem `JWT_SECRET` configurado, sem segredo padrão.

A consulta abre com todas as faturas carregadas, sem restringir automaticamente ao mês atual. Os filtros de início/fim continuam disponíveis para selecionar o período desejado. A página informa que possui seu próprio layout ao aplicativo, evitando duplicação de menu, cabeçalho e título.

## Instalação

As únicas estruturas novas são `FaturaFreteLote`, `FaturaFreteDocumento` e `FaturaFreteRevisao`. A migração é aditiva e independente dos fretes de motoristas. Não execute uma sequência de migrações antigas sem revisar o histórico existente.

Consulta sem gravação:

```powershell
node scripts/instalar-conferencia-faturas.cjs
```

Instalação somente da migração de conferência (executar após aprovação do responsável pelo banco):

```powershell
node scripts/instalar-conferencia-faturas.cjs --apply
```

O script carrega as mesmas variáveis de ambiente do Next.js e usa a `DIRECT_URL` PostgreSQL já configurada no projeto, pois a conexão do aplicativo não tem permissão CREATE. Verifica se as três tabelas estão ausentes e executa somente `20261126120000_conferencia_faturas` em transação. Se houver histórico Prisma, registra a migração nele. Estrutura parcial é bloqueada para revisão. Quando não existe histórico Prisma, não cria um histórico incompleto para o restante do sistema.

Gerar cliente Prisma e iniciar o sistema:

```powershell
node node_modules/prisma/build/index.js generate
node node_modules/next/dist/bin/next dev
```

Nenhuma tabela é criada automaticamente ao abrir a página. Sem a migração, a API retorna 503 com mensagem de instalação pendente.

## Uso

1. Use **Buscar faturas no SSW** para consultar diretamente o portal, ou **Importar arquivo** para conferir planilhas. É possível selecionar até 10 arquivos por lote, com limite total de 8 MB; arquivos selecionados são conferidos e confirmados juntos. A planilha original identifica múltiplas transportadoras pelas abas. Exportações `.sswweb` do SSW são reconhecidas pela linha `Fatura:` e pelas colunas resumidas; o sistema identifica a transportadora pelo código no nome do arquivo. Em lote, cada arquivo precisa identificar transportadora e fatura; arquivos que precisem de seleção manual devem ser importados individualmente.
2. Confirme a importação. A página seleciona o período de emissão encontrado no arquivo e consulta automaticamente as notas vinculadas na API da Santri, usando `API_EXTERNA_USERNAME` e `API_EXTERNA_PASSWORD` configurados somente no servidor. A consulta roda em grupos pequenos, mostra progresso e pode ser interrompida entre os grupos. O ambiente local atual usa HTTP; configure `API_EXTERNA_BASE_URL` com HTTPS antes de usar fora de uma rede controlada.
3. Falhas da API preservam os snapshots anteriores e ficam pendentes; não são tratadas como nota inexistente. Documentos sem notas vinculadas, com conflito de fatura ou sem chave NF-e nem a combinação série+emitente não são consultados. Documentos com mais de 12 notas ficam sinalizados para revisão, pois excedem o limite seguro por solicitação.
4. Use **Conferir** para revisar número, série, CNPJ emitente e chave das notas, UF e regra de cálculo. Registre uma justificativa. Para usar a mesma regra em todos os documentos filtrados, clique **Definir regra da seleção**; isso inclui outras páginas da tabela.
5. Consulte documentos, resumo por fatura ou gráficos. Exporte Excel/PDF com os filtros atuais. Os relatórios informam cobertura, cálculos e origem.

Por padrão, **Salvar somente novos** grava apenas documentos ainda não cadastrados. Documentos existentes são ignorados sem alteração, inclusive quando o conteúdo mudou ou o CTRC aparece associado a outra fatura; a prévia mostra quantos serão ignorados. Para atualizar conteúdo existente, desmarque essa opção e autorize a substituição; as versões anteriores ficam no histórico. Sem a opção padrão, um CTRC associado a outra fatura bloqueia a confirmação para revisão. Reimportar exatamente o mesmo arquivo continua idempotente.

A lista inicial mostra os documentos já gravados e não consulta o SSW automaticamente. Para buscar novas faturas, abra as sessões SSW no mesmo computador do servidor Next, conclua o login de cada transportadora e use **Buscar faturas no SSW**. A integração REST existente autentica na API SSW para operações genéricas e de rastreamento; a consulta de faturas da opção 104 ainda usa o portal autenticado no navegador. Se a página falhar após trocar de branch ou atualizar o schema, regenere o Prisma Client com `node node_modules/prisma/build/index.js generate` e reinicie o servidor Next.

## Recebimento direto de faturas SSW

O WebService oficial SSW para faturas emitidas é um envio **push** (POST JSON para uma URL do cliente), não uma API de consulta histórica. A transportadora precisa habilitar o EDI `SSW2658 - WebService Envio Faturas Padrão SSW Sistemas` e cadastrar a URL HTTPS pública, usuário e senha do destinatário. A documentação SSW não especifica o esquema HTTP dessas credenciais; o receptor abaixo espera HTTP Basic, que deve ser confirmado com cada transportadora antes do cadastro.

Configure um usuário e senha independentes por conta, sem reutilizar as credenciais do portal:

```text
SSW_FATURAS_WEBHOOK_ACCERT_USERNAME
SSW_FATURAS_WEBHOOK_ACCERT_PASSWORD
SSW_FATURAS_WEBHOOK_EXPRESSO_GOIAS_USERNAME
SSW_FATURAS_WEBHOOK_EXPRESSO_GOIAS_PASSWORD
SSW_FATURAS_WEBHOOK_ZANUELLO_USERNAME
SSW_FATURAS_WEBHOOK_ZANUELLO_PASSWORD
SSW_FATURAS_WEBHOOK_DETAFRA_USERNAME
SSW_FATURAS_WEBHOOK_DETAFRA_PASSWORD
```

Cadastre cada URL com seu identificador: `/api/conferencia-faturas/webhook/ssw/ACCERT`, `/EXPRESSO_GOIAS`, `/ZANUELLO` ou `/DETAFRA`. O receptor valida autenticação, formato e soma dos CTRCs, grava cada fatura de forma idempotente e responde com o `retorno` e protocolo exigidos pelo SSW. Faturas emitidas podem conter dados sem peso, cidade, UF e emissão do CTRC; esses campos permanecem pendentes para revisão. Este receptor cobre faturas emitidas; os EDI distintos de liquidação (`SSW2658 F(2)`) e cancelamento (`SSW2658 F-3`) ainda não alteram o status no relatório.

Como o SSW inicia as chamadas, um servidor local não é acessível diretamente pela transportadora. Após publicar a aplicação em HTTPS, forneça a URL pública a cada transportadora e confirme a autenticação e um envio de teste. O push também não recupera faturas históricas: importe-as por arquivo ou use a consulta existente enquanto precisar do histórico.

Documentação oficial:

- [WebService para Envio de Faturas Emitidas](https://ssw.inf.br/ajuda/webservicesEnvioFatura.html)
- [WebService para Envio de Faturas Liquidadas](https://ssw.inf.br/ajuda/webservicesEnvioFaturaLiquidadas.html)
- [WebService para Envio de Faturas Canceladas](https://ssw.inf.br/ajuda/webservicesEnvioFaturaCancelada.html)

## Referências e limites

- Regras da planilha são referências operacionais; não comprovam contrato nem vigência. Maior entre mínimo/peso/valor é uma escolha explícita do responsável pela conferência, não uma regra presumida.
- Expresso Goiás apresenta dois mínimos por UF e variantes de fator no frete valor. Os perfis disponíveis são combinações propostas desses valores e devem ser selecionados explicitamente. A coluna de cálculo histórica não é reutilizada como validação automática e o fator 1,08 não é duplicado.
- Zanuello permanece sem referência de tarifa até existir informação própria. Os quatro nomes aparecem nos filtros; o formato de exportação Zanuello ainda não foi comprovado por arquivo real.
- Devolução, FOB, TDE, pedágio e outros adicionais sem regra independente ficam pendentes. Peso divergente pede revisão de cubagem e agrupamento.
- A observação de crédito Accert de R$ 1.250,00 é histórica; não reduz automaticamente qualquer fatura.
- Até 8 MB por arquivo, 5.000 documentos por importação/consulta, 20.000 linhas e 200 colunas por aba. São aceitos `.xls`, `.xlsx`, `.csv` e `.sswweb`; arquivos devem seguir um dos formatos resumido ou detalhado SSW. O sistema rejeita abas incompatíveis e informa colunas obrigatórias ausentes.
- A consulta Santri é feita automaticamente após a importação e também pode ser refeita manualmente, em lotes pequenos, com progresso e interrupção entre grupos. Número isolado não gera associação segura: é necessária chave coincidente ou número+série+emitente; documentos sem esses dados ficam sinalizados sem atualizar notas. Chaves numéricas que perderam precisão no Excel não são reconstruídas.
- Quando a rota por número/série falha e a emissão da nota é conhecida, a integração usa a consulta documentada de notas completas por dia, com paginação limitada e validação estrita de identidade. A consulta por dia é compartilhada por até um minuto para evitar reler a mesma base a cada documento.
- A consulta direta SSW é iniciada pelo botão da página; não é uma tarefa agendada. Não envia contestações, não paga faturas e não controla recebimento de créditos.

## Verificação

```powershell
node -r ts-node/register -r tsconfig-paths/register tests/conferencia-faturas.test.ts
node -r ts-node/register -r tsconfig-paths/register tests/conferencia-faturas-api.test.ts
node -r ts-node/register -r tsconfig-paths/register tests/conferencia-faturas-persistence.test.ts
node -r ts-node/register -r tsconfig-paths/register tests/conferencia-faturas-export.test.ts
```

O teste de importação também usa a planilha original quando presente em Downloads. Sem ela, os testes sintéticos continuam portáveis. A persistência é testada por um adaptador de banco em memória, executando o repositório real; não grava dados de teste em produção.

## Evidências desta entrega

- Arquivo original: 296 documentos, cinco faturas, R$ 22.741,45; subtotais e seis marcações históricas NOK preservados.
- Santri, consulta somente leitura: NF 101409, série 1, peso 31,48 kg e valor R$ 742,58, com chave e emitente identificados. A rota por número respondeu HTTP 500; a alternativa documentada por data retornou a nota corretamente.
- Next.js compilou a página e retornou HTTP 200; APIs retornaram 401 sem sessão e 403 para usuário comum. Com sessão administrativa, retornam 503 enquanto as tabelas não estiverem instaladas.
- O banco foi confirmado pelo usuário como produção. A verificação de instalação foi somente leitura e confirmou ausência das três tabelas. Nenhuma migração ou importação foi executada nele.
- A checagem TypeScript global já apresentava erros em arquivos existentes (por exemplo `CriarControleContent_ref.tsx`, `pages/admin/motoristas/index.tsx`, páginas antigas de relatórios e cópias em `tmp/painel-publicacao`). Eles não foram alterados por este módulo. O script existente `type-check` mascara falhas; a validação desta entrega usa o compilador diretamente.
- A revisão independente de código foi concluída e os achados de identidade, importação e autenticação foram corrigidos. A validação visual automatizada não foi concluída: o Chrome headless local encerrou antes de gerar uma captura. Não foi executado fluxo com gravação no banco real, por se tratar de produção.

## Ativação do banco em 26/11/2026

Após autorização explícita do usuário, as três tabelas foram criadas em produção pela conexão direta PostgreSQL. Antes da instalação, confirmou-se que a conexão direta e a conexão do aplicativo apontavam para o mesmo banco e os mesmos dados existentes. As consultas pela conexão do aplicativo confirmaram as três tabelas acessíveis e vazias. Nenhuma fatura foi importada e nenhum controle, nota ou frete existente foi alterado.

O banco não possui `_prisma_migrations`; nenhum histórico parcial foi criado. O instalador cria somente a estrutura nova e, ao ser executado novamente, identifica as tabelas existentes. A importação foi ajustada ao limite de 15 segundos por transação do Prisma Accelerate deste ambiente, com teste de regressão.

## Carga inicial e ajuste da página

Após nova autorização do usuário para começar a trazer os dados, a planilha `Conferencia de Faturas - Q1 Abril.xls` foi importada em produção: 296 documentos, cinco faturas, R$ 22.741,45. A reexecução identificou o mesmo lote e não duplicou documentos.

O cruzamento atualizou 293 documentos com notas Santri; três permaneceram com vínculo ambíguo, sem substituir os snapshots por uma nota incerta. As classificações conhecidas da coluna `TIPO CALCULO` foram aplicadas como referência inicial por revisões auditadas, sem escolher automaticamente as variantes da Expresso Goiás. Resultado inicial: 153 conformes à referência, 28 divergentes, 112 pendentes de regra e três vínculos ambíguos. Não houve falhas de consulta nem notas marcadas como não encontradas nesta carga.

O aviso longo solicitado pelo usuário foi retirado da página. A duplicação de menu e cabeçalho foi corrigida com `usesAppLayout` e o título interno do layout foi desativado, mantendo o título da página. Um teste da composição real com `_app` confirmou um menu, um cabeçalho e um título. A consulta inicial agora mostra o histórico carregado sem restringir o mês atual; os filtros de período permanecem disponíveis.
