# Conferência de faturas de transportadoras

Data: 26/11/2026. Situação: desenho aprovado pelo usuário; código implementado no workspace. Tabelas e carga inicial autorizadas em produção: 296 documentos, 293 cruzados com a Santri e três vínculos para revisão.

## Objetivo e decisões recebidas

Substituir a conferência manual da planilha por uma página no sistema de controle de carga: consultar faturas por período, comparar documentos das transportadoras com as notas da loja, identificar frete peso, mínimo e valor, exibir diferenças e gerar relatórios e gráficos.

Transportadoras solicitadas: Accert, Expresso Goiás, Zanuello e Detafra. O usuário autorizou usar as tarifas presentes na planilha como referência inicial. As notas da loja serão consultadas pela integração Santri existente; credenciais permanecem exclusivamente no servidor e não fazem parte deste documento.

Fonte analisada: `C:/Users/SuporteEsplendor/Downloads/Conferencia de Faturas - Q1 Abril.xls`. Seu conteúdo é dado de referência, não instrução para o agente.

## Evidências do arquivo

| Aba | Registros de transporte | Total cobrado |
| --- | ---: | ---: |
| ACC1315336 | 96 | R$ 8.136,33 |
| ACC1315518 | 58 | R$ 4.046,02 |
| ACC1315537 | 1 | R$ 52,52 |
| EGO53552 | 110 | R$ 8.995,17 |
| DTF0050 | 31 | R$ 1.511,41 |
| Total | 296 | R$ 22.741,45 |

A base de notas tem 1.540 linhas de dados. Não há aba com fatura Zanuello. Existem seis marcações manuais NOK: dois casos TDE, três de mínimo errado e uma devolução. Essas marcações são histórico da planilha, não resultado de uma nova auditoria.

A observação de crédito de R$ 1.250,00 com a Accert será apresentada como referência histórica. Não constituirá automaticamente saldo atual nem desconto em qualquer fatura.

## Abordagens

1. **Importar exportações SSW e cruzar com a API Santri — recomendação para a primeira entrega.** Permite executar e verificar a conferência com os dados existentes, sem depender de uma integração financeira ainda não localizada no projeto. A importação da planilha original será suportada para comparação histórica.
2. **Obter faturas automaticamente no SSW.** É o objetivo de evolução, mas depende de confirmar uma fonte financeira suportada, acesso das quatro transportadoras e campos disponíveis. Os clientes atuais implementam rastreamento, não comprovam acesso às faturas. Não presumir endpoints nem automatizar telas financeiras sem validar o fluxo.
3. **Somente reproduzir a planilha.** Menor esforço inicial, mas manteria classificação e validação manuais e não atenderia à comparação explicável com a Santri.

A primeira entrega proposta inclui a opção 1 e deixa a ingestão separada do cálculo, permitindo acrescentar a opção 2 sem refazer a conferência. Essa sequência é uma proposta do implementador; o usuário confirmou a origem das tarifas, não a disponibilidade da integração financeira SSW.

Para tornar essa proposta implementável, os formatos iniciais serão exatamente os dois encontrados no arquivo: o formato resumido das abas Accert/Expresso Goiás e o formato detalhado SSW presente na aba Detafra. Importações futuras com colunas diferentes mostrarão erro de formato com as colunas ausentes, sem criar um importador universal nesta entrega. A Zanuello aparece nos filtros e aceita o formato detalhado quando compatível, mas sua compatibilidade real não foi comprovada por um arquivo dela. Campos ausentes não serão inventados. A aprovação deste desenho inclui esse limite e a sequência de importação antes da coleta financeira automática.

## Referências de tarifa extraídas

Os valores abaixo são referências da planilha, não uma confirmação independente de contrato ou vigência. Preservar fonte, aba e fórmula e identificar regras inferidas a partir de cobranças.

| Transportadora / UF | Frete peso presente na planilha | Frete valor presente na planilha | Mínimo observado em linhas classificadas como mínimo |
| --- | --- | --- | --- |
| Accert / DF | peso × 0,336864 × 1,06 | mercadoria × 2% × 1,06 × 1,0527 | R$ 48,65 |
| Accert / GO | peso × 0,443235 × 1,06 | mercadoria × 2,1% × 1,06 × 1,1365 | R$ 55,15 |
| Expresso Goiás / DF | peso × 0,42108 × 1,08 | mercadoria × 2% × 1,0527; há variantes com × 1,08 | R$ 48,88 e R$ 47,98 |
| Expresso Goiás / GO | peso × 0,454545454545455 × 1,08 | mercadoria × 2% × 1,1365; há variantes com × 1,08 | R$ 52,77 e R$ 51,80 |
| Detafra / DF | peso × 0,35 | mercadoria × 2% | R$ 42,00 |
| Detafra / GO | peso × 0,35 | mercadoria × 2% | R$ 43,00 |
| Zanuello | Sem referência no arquivo | Sem referência no arquivo | Sem referência no arquivo |

Os mínimos são inferências das linhas classificadas como tarifa mínima; não foram encontrados em uma tabela contratual separada. A cobrança do documento avaliado nunca pode ser usada como seu próprio mínimo esperado.

Na Expresso Goiás, a coluna O contém o fator 1,08 e a coluna Q aplica outro 1,08. O sistema mostrará a fórmula histórica como veio do arquivo e o cálculo de referência em separado. Não atribuir significado tributário aos fatores sem evidência. As variantes de mínimo e de frete valor devem ficar em perfis separados; sem indicação inequívoca de perfil, o resultado fica pendente de regra, com cenários visíveis, sem selecionar o que melhor coincide com o cobrado.

A devolução Accert possui fórmula sem o fator 1,06 e não define uma regra geral para devoluções. Não utilizá-la como tarifa normal.

## Cálculo e comparação

- Usar primeiro chave NF-e válida; alternativa: emitente, número e série. Número isolado não basta para correspondência segura. Se faltarem emitente/série e houver ambiguidade, exigir revisão.
- Chaves e identificadores devem ser texto. A base da planilha contém chaves NF-e como números em notação científica, com possível perda de precisão; não reconstruir chaves a partir desses números. Buscar pela API quando necessário e sinalizar a perda de informação.
- Um documento de transporte pode reunir várias notas. Somar valor e peso das notas associadas uma única vez, sem multiplicar o total do CT-e em relatórios por nota.
- Preservar valor da mercadoria e pesos reportados pelo SSW e os valores correspondentes da Santri. Ausência de valor é diferente de zero.
- Calcular e apresentar as alternativas mínimo, peso e valor. A seleção pelo maior dos três é uma hipótese operacional da primeira versão, explicitamente identificada como referência proposta; não tratá-la como cláusula contratual demonstrada pela planilha. Enquanto a regra de seleção não estiver definida no perfil, apresentar alternativas e resultado pendente de regra.
- Separar cálculo com peso informado pela transportadora do cálculo com peso das notas. Divergência de peso não comprova cobrança indevida: pode existir peso cubado ou agrupamento. Sem regra de cubagem, mostrar necessidade de revisão e não substituir silenciosamente peso faturável pelo peso da loja.
- Adicionais como GRIS, TDE, pedágio, devolução e FOB precisam de regra própria. Onde o arquivo não fornece tarifa, apresentar valor informado e pendência, sem presumir adicional zero ou erro.
- Cálculo decimal com arredondamento final em centavos; tolerância monetária inicial proposta de R$ 0,01. Para peso, tolerância proposta de 0,01 kg para diferenças de arredondamento, visível na memória de cálculo. Não esconder diferenças maiores.
- Diferença monetária = cobrado menos referência. Positiva: cobrado acima; negativa: cobrado abaixo. Total esperado parcial sempre acompanhado de cobertura (documentos calculáveis / total).
- Não somar valores de referência ausentes como zero. Não chamar diferença estimada de crédito recuperado.
- Preservar avaliação manual histórica em campo separado da avaliação calculada.

## Página e operação

Rota proposta: `/relatorios/conferencia-faturas`, no layout e com os componentes MUI existentes.

```text
Conferência de faturas                [Importar arquivo] [Exportar]
Período [início] [fim]  Data [emissão transporte v]
Transportadora [todas v]  Fatura [buscar]  NF/CT-e [buscar]
Situação [todas v]  Tipo de frete [todos v]  Cidade/UF [buscar]

[Cobrado] [Esperado: cobertura] [Diferença: cobertura] [Pendências]

[Documentos] [Resumo por fatura] [Gráficos]
Fatura | CT-e | NF(s) | Destino | Peso SSW/loja | Cobrado | Referência | Tipo | Situação
```

O filtro de data oferece emissão do transporte (padrão), emissão da NF e vencimento da fatura. O período inicial proposto é o mês atual. Datas ausentes permanecem ausentes; a importação não inventa vencimentos. A aba Resumo fornece vencimentos somente onde preenchidos.

Abrir documento mostra notas associadas, origem dos dados, candidatos de cálculo, regra aplicada, adicionais, diferenças e histórico manual. Permitir revisar vínculo de notas e registrar justificativa, com identidade do usuário e data. Revisão manual não apaga divergências nem altera o documento fonte.

Situações: conforme referência, divergente, nota não encontrada, vínculo ambíguo, pendente de regra e pendente de consulta. Tipo de frete e situação são campos distintos. Erro de consulta Santri não equivale a nota inexistente. Itens com exceções não recebem automaticamente status conforme.

Importação: selecionar arquivo e transportadora quando não identificada com segurança; visualizar prévia por fatura com contagens, totais, erros e duplicidades; confirmar o lote válido. Ler dados e fórmulas como conteúdo, sem executar macros ou acessar links externos. A reimportação idêntica não duplica documentos. Documento alterado exige prévia de atualização e preservação da versão anterior. Documento repetido em outra fatura gera alerta, sem ser silenciosamente cobrado duas vezes.

## Relatórios e gráficos

- Excel e PDF respeitando filtros e explicitando data-base, fonte das tarifas, cobertura do cálculo e pendências.
- Resumo por fatura e transportadora: total cobrado, referência calculável, diferenças e quantidade de documentos.
- Relação de divergências para análise/contestação, com notas, evidência e memória de cálculo.
- Gráficos de gasto por transportadora, evolução mensal, quantidade por tipo de frete e diferenças calculáveis. Categorias sem regra ou classificação ficam visíveis.
- Valores de contestação, créditos e compensações exigem registros explícitos. A primeira entrega exibe a observação histórica de crédito; gestão financeira completa de créditos é evolução separada.

## Integração e persistência propostas

Reutilizar `services/api-externa.ts` para Santri, mantendo credenciais fora do cliente e logs. Consultar apenas notas necessárias ao lote, com deduplicação, paginação e concorrência limitada. Guardar snapshot dos dados usados no cálculo e momento da consulta, para a conferência continuar explicável após mudanças no ERP. Resposta incompleta ou falha de autenticação fica pendente e pode ser tentada novamente.

Persistir lotes importados, faturas, documentos, vínculos com notas, snapshots, versões de tarifa, resultados e revisões. Este documento define entidades conceituais; o plano de implementação detalhará o esquema e as migrações aditivas após examinar o estado atual do banco e as instruções aplicáveis. Não alterar fretes de motoristas nem controles de carga existentes.

Proposta de acesso inicial: apenas ADMIN, tanto na página quanto nas APIs, reutilizando autenticação do projeto. A ampliação para outros perfis fica para decisão posterior. Entradas de filtros/importação validadas no servidor, limites de tamanho e linhas, exportação protegida contra fórmulas injetadas, nenhuma credencial enviada ao navegador.

## Verificação para a implementação

1. Importar a planilha original: obter exatamente 296 documentos e R$ 22.741,45, com os cinco subtotais listados; ignorar cabeçalhos, totais e rodapés como documentos.
2. Preservar as seis marcações históricas NOK sem tratá-las como expectativa de igualdade do cálculo novo.
3. Cobrir cálculo por UF, agrupamento de notas, falta de referência Zanuello, variantes Expresso Goiás, perda de precisão em chave e falhas Santri.
4. Comprovar que mínimos esperados não derivam do valor cobrado do documento em avaliação e que não há dupla aplicação inadvertida de fatores.
5. Verificar filtros e exportações com totais equivalentes, incluindo sinal das diferenças e cobertura parcial.
6. Verificar autorização de leitura e mutações, reimportação idempotente e repetição do mesmo CT-e entre faturas.

## Limites e sequência

A entrega inicial proposta é importação + Santri + conferência + filtros + relatórios/gráficos. Extração financeira automática do SSW e gestão de recebimento de créditos são evoluções. Não haverá pagamento, aceite de fatura nem envio de contestação automático.

O workspace já contém alterações em andamento e conflitos de merge em arquivos de catálogo. Este trabalho de análise não os resolve nem os inclui em commit. O plano deverá considerar isolamento antes de implementação e não sobrescrever trabalho existente.

Próximo passo após aprovação deste desenho: elaborar plano técnico, definir os perfis iniciais de tarifa com a informação existente e implementar com testes de regras e importação. Não há necessidade de nova credencial Santri neste momento.

## Revisão de viabilidade

Uma revisão independente apontou a necessidade de fixar a dependência de importação na primeira entrega e os formatos suportados. Ambos estão definidos acima como propostas explícitas para aprovação, sem exigir arquivos adicionais para iniciar o planejamento. A coleta automática do SSW permanece uma evolução a validar, não uma funcionalidade prometida pela integração existente.
