# Auditoria — Minha Separação

Consulta em 21/12/2026, aproximadamente 09h40, horário de Brasília.

## Escopo

Verificação da fila de automação da página Minha Separação, com leituras dos bancos configurados localmente. Todas as transações SQL usaram READ ONLY. Nenhuma tarefa foi criada, consumida, reprocessada ou alterada.

## Evidências observadas

- A configuração local `AUTOMATION_DATABASE_URL` contém um endereço de exemplo. O código de desenvolvimento usa, nesse caso, o banco `automation_db` derivado de `DIRECT_URL`.
- Nessa base de automação antiga, há um agente habilitado cujo último heartbeat é de 11/11/2026 às 15h31 de Brasília; três tarefas de impressão de novembro estão QUEUED e não há jobs criados nos últimos sete dias.
- A base principal consultada tem a coluna `Pedidos.jobIds`, conforme a migração de rastreamento de jobs.
- Pedido 204617: associação anterior falhou em 18/12; uma nova associação foi finalizada em 18/12 às 17h18 de Brasília.
- Pedido 204668: duas associações terminaram em FALHA_AUTOMACAO em 19/12, às 18h10 e 18h11 de Brasília.
- Os IDs dos jobs atuais do banco principal não são encontrados na base de automação acessada pelo fallback local. Por isso essa base antiga não deve ser usada para concluir se o robô de produção está online.
- O processo local `biometric-agent` estava aberto. Isso comprova somente a presença do agente biométrico, sem comprovar a saúde do executor ERP.

## Limites da checagem de produção

A revisão automática de segurança rejeitou a obtenção e o uso de credenciais de produção a partir da Vercel, pois a solicitação cobria auditoria mas não extração de segredos. A tentativa não foi executada.

Uma alternativa limitada a metadados, sem leitura ou descriptografia de valores, foi permitida, mas a Vercel retornou HTTP 403 para a conta conectada.

Conclusão: há falhas recentes registradas e uma configuração local incompleta; a saúde atual do agente e da fila em produção permanece sem confirmação. É necessário acesso autorizado ao ambiente de automação de produção ou ao painel administrativo autenticado para concluir a análise.

## Fontes locais

- `tmp/minha-separacao-audit-20261221.json`
- `lib/automation-prisma.ts`
- `lib/separacao-jobs.ts`
- `lib/separacao-job-sync.ts`
- `pages/admin/automacao/index.tsx`
