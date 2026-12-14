# Conferência de faturas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Importar faturas SSW, conferir contra notas Santri e entregar consulta, memória de cálculo e relatórios.
**Architecture:** Núcleo puro para leitura e cálculo; APIs protegidas para prévia, persistência, consultas e revisão; página MUI integrada ao menu atual. Importações e revisões preservam versões e snapshots.
**Tech Stack:** Next.js Pages Router, TypeScript, Prisma/PostgreSQL, zod, xlsx, pdf-lib e MUI existentes.
**Spec:** `docs/superpowers/specs/2026-11-26-conferencia-faturas-design.md`, aprovada pelo usuário em 26/11/2026.

## Global Constraints

- Usar tarifas da planilha como referências; não inventar vigência nem tarifa Zanuello.
- Somente ADMIN nas APIs e na página. Credenciais Santri exclusivamente no servidor.
- Não alterar fretes de motoristas nem resolver alterações/conflitos preexistentes.
- Valores monetários em centavos; não confundir ausência de referência com zero.
- Importação antes de coleta automática SSW; nenhuma ação financeira externa.

## Review Focus

1. Cabeçalhos diferentes e linhas de totais: aceitar dois formatos conhecidos e rejeitar formato incompatível.
2. Chave NF-e numérica e número ambíguo: preservar pendência em vez de vincular outra nota.
3. Reimportação e documento repetido entre faturas: idempotência e conflito transacional.
4. Falha Santri e campos ausentes: preservar snapshot anterior e indicar pendência de consulta.
5. Totais parciais e exportação: mesma seleção, cobertura explícita, textos sem execução de fórmulas.

## Task 1 — Importação e regras

**Files:** `lib/conferencia-faturas/{types,import,calculate,report}.ts`; `tests/conferencia-faturas.test.ts`.
**Interfaces:** `parseWorkbook(buffer, filename, carrier?) -> ImportPreview`; `evaluateDocument(document) -> Evaluation`; `filterDocuments(documents, filters) -> Document[]`; `summarize(documents) -> Summary`.

- [x] Escrever testes: arquivo real produz 296 documentos, 2.274.145 centavos, cinco subtotais e seis NOK; não contar rodapés; tarifas mínimo independentes do cobrado; variantes EGO pendentes; agrupamento sem dupla contagem; tolerâncias e ausências.
- [x] Executar `npx ts-node -r tsconfig-paths/register tests/conferencia-faturas.test.ts` e observar RED.
- [x] Implementar tipos, leitor xlsx de formatos resumido/detalhado, cálculo de candidatos e filtros/agrupamentos.
- [x] Reexecutar testes e obter GREEN.

## Task 2 — Persistência, Santri e APIs

**Files:** `prisma/schema.prisma` (somente adição), `prisma/migrations/20261126120000_conferencia_faturas/migration.sql`, `lib/conferencia-faturas/{repository,api,santri}.ts`, `pages/api/conferencia-faturas/{index,importar,sincronizar,revisar}.ts`; `tests/conferencia-faturas-api.test.ts`.
**Interfaces:** repositório persiste documentos e snapshots, lotes e revisões em três tabelas novas; APIs retornam `{data}` ou `{error:{code,message}}`.

- [x] Testes RED de 401/403 antes de acesso ao banco, validação, idempotência, conflito e distinção de falha versus ausência Santri.
- [x] Adicionar modelos com índices/uniqueness de lote e documento, centavos inteiros, JSON de snapshots e revisões; migração somente aditiva.
- [x] Implementar prévia sem persistência, confirmação por releitura do arquivo, listagem limitada, sincronização em lotes pequenos e revisão auditada com controle de versão.
- [x] Santri: usar método de consulta estrito do serviço existente (sem fallback por número como identificação), autenticação existente, timeout e erro explícito. Deduplicar consultas e conferir número/série/chave/emitente da resposta antes de associar.
- [x] Executar testes e gerar Prisma; aplicar somente migração nova se conexão e permissões permitirem, sem executar migrações antigas pendentes.

## Task 3 — Página, gráficos e exportação

**Files:** `pages/relatorios/conferencia-faturas.tsx`, `components/conferencia-faturas/{ImportDialog,DocumentDialog,Charts}.tsx`, `lib/conferencia-faturas/export.ts`, `components/layout/AppLayout.tsx` (somente item do menu).
**Interfaces:** filtros comuns usados em página e exportação; prévia apresenta contagens, datas e conflitos; detalhe apresenta candidatos, origem, notas, revisão e histórico.

- [x] Testes RED de filtros, cobertura parcial e exportação segura no núcleo; UI verificada por compilação e revisão.
- [x] Implementar consulta paginada, filtros de período/data-base, transportadora, fatura, NF/CT-e, destino, tipo e situação; indicadores e resumo por fatura.
- [x] Implementar importação com prévia e confirmação, seleção de transportadora/fatura quando necessárias, atualização explícita com preservação de versão.
- [x] Implementar detalhe com revisão de vínculos, justificativa e histórico; atualização Santri com progresso e cancelamento entre lotes.
- [x] Implementar gráficos acessíveis e exportação Excel/PDF da seleção, com cobertura e referência usadas. Importar bibliotecas de exportação sob demanda.

## Task 4 — Verificação e revisão

- [x] Executar novos testes e regressões relevantes; executar checagem TypeScript real (sem script que mascara erro) e lint somente dos arquivos alterados.
- [x] Verificar leitura real da planilha, totais por fatura, conflitos de reimportação, autorização, consulta Santri e acesso à página quando ambiente permitir.
- [x] Revisão independente do código final, correção de falhas importantes e nova execução dos testes afetados.
- [x] Documentar limitações efetivamente encontradas e instruções de uso.

## Ledger

- Início: usuário aprovou desenho e implementação com importação SSW primeiro. Execução contínua nesta sessão; sem nova etapa de aprovação para escolhas rotineiras já autorizadas.
- Decisão de workspace: trabalhar com arquivos novos e pequenas alterações aditivas no checkout compartilhado. Não criar worktree nem mover trabalho do usuário sem consentimento; não realizar commits enquanto existem conflitos preexistentes.
- Direção visual: reutilizar fontes, cores semânticas e layout MUI existentes; tabela legível, números alinhados à direita, pendências por texto e cor, detalhe progressivo e gráficos acompanhados de totais textuais. Sem nova identidade visual.
- Task 1 implementada: leitor validado com a planilha real, 296 documentos, cinco faturas e 2.274.145 centavos; testes de tarifas, identidades, agrupamentos, filtros e cobertura.
- Task 2 implementada: três modelos/migração aditiva, repositório transacional com idempotência e revisão otimista, APIs ADMIN e consulta Santri. Testes de API e persistência executam código real com a fronteira de banco/HTTP substituída em memória.
- Task 3 implementada: página e menu, importação com prévia, filtros, indicadores, detalhe/revisão, aplicação de perfil por seleção, gráficos de gastos/evolução/tipos/diferenças e Excel/PDF com memória e origem.
- Revisão independente concluída: identidade incompleta, chave divergente, formato incompleto, segredo padrão e perda do valor de mercadoria SSW corrigidos. Testes de regressão adicionados e observados falhando antes das correções correspondentes.
- Relatórios e gráfico de diferenças foram tratados como requisitos da entrega: memória e origem incluídas em aba própria, PDF com quebra de linha sem truncamento e gráfico com cobertura por transportadora.
- Integração real somente leitura: rota Santri por número retornou HTTP 500. OpenAPI do próprio serviço confirmou a consulta de notas completas por dia; alternativa implementada com paginação limitada, cache breve por usuário/data e identidade estrita. NF 101409/1 conferida: 31,48 kg, R$ 742,58, chave e emitente identificados.
- Produção: usuário confirmou que o banco é de produção. Nenhuma DDL ou importação foi executada. Script específico de instalação criado; modo somente leitura confirmou ausência das três tabelas. Instalação deve ocorrer somente após autorização final.
- Verificação HTTP: Next.js compilou a página (200); API sem sessão 401, usuário comum 403, administrador 503 por migração pendente. Nenhum dado de conferência foi gravado em produção.
- Ambiente: checagem TypeScript global apresenta erros preexistentes fora desta entrega; compilador executado diretamente e arquivos novos verificados separadamente no relatório. Lint do módulo: zero erros e seis avisos de tipos any.
- Limitação de QA visual: tentativas com Chrome headless local e APIs simuladas não produziram captura; o navegador encerrou com código 2147483651 e o controle CDP não respondeu. Não foi alegado teste visual/click-through completo. Scripts e logs temporários estão ignorados em `/tmp/conferencia-*`.
- Entrega mantida no checkout compartilhado, sem merge, push ou commit, preservando os conflitos e alterações preexistentes.
- Ativação autorizada pelo usuário: três tabelas criadas em produção em 26/11/2026. A conexão Prisma do aplicativo não possui CREATE; a DIRECT_URL foi verificada como mesmo banco/dados e usada via pg, seguindo o padrão de migração existente. Nenhuma migração anterior foi executada e nenhum histórico Prisma inexistente foi criado.
- Verificação após DDL: conexão do aplicativo consultou as três tabelas, todas com zero registros. Nenhuma fatura ou dado de teste foi inserido. A importação foi corrigida de 30 para 15 segundos por transação, conforme limite real do Accelerate; teste RED → GREEN de persistência confirmou a compatibilidade.
- Teste HTTP local após instalação encontrou erro de cache do servidor de desenvolvimento (`__webpack_require__.a is not a function`), anterior à execução do handler. A verificação do handler real com autenticação e banco de produção foi executada diretamente, sem gravações. A existência e o acesso às tabelas foram verificados independentemente do servidor local.
- Ajuste posterior solicitado: aviso longo removido; `ConferencePage.usesAppLayout = true` impede layout global duplicado; `showHeader={false}` mantém um único título. Teste SSR da composição real de `_app` observado RED (dois menus) → GREEN (um menu, um cabeçalho, um título). Consulta inicial sem datas para tornar o histórico carregado visível; filtros de período preservados. Lint dos arquivos ajustados sem erros/avisos e TypeScript sem diagnósticos nesses arquivos; revisão independente sem achados importantes.
- Carga inicial explicitamente autorizada: lote de 296 documentos/R$ 22.741,45 importado uma vez, com reexecução idempotente. Classificações conhecidas da planilha aplicadas por revisão auditada; variantes EGO não presumidas. Santri: 293 documentos atualizados, três vínculos ambíguos, zero falhas e zero não encontrados. Estado inicial: 153 conformes, 28 divergentes, 112 pendentes de regra e três vínculos ambíguos. Nenhuma operação financeira externa foi executada.
