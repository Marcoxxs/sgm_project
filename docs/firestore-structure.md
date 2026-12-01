# SGMLab — Estrutura do Cloud Firestore (PROMPT 07B.1)

Documento da persistência operacional implementada. A Home, os Cadastros e os Registros usam
`firestoreLabRepository`; o `memoryLabRepository` permanece apenas para os testes automatizados,
sem fallback silencioso em produção.

## 1. Princípios

- Uma única fonte de verdade por conceito: pessoas, sessões, computadores, manutenção e contador.
- Identificadores internos estáveis: o ID do documento em `people` (gerado pelo Firestore) é o
  `personId` usado em sessões e chaves, independente da matrícula ou do código VIS.
- Matrícula sempre como **string** (`"00123"`); código VIS imutável (`VIS-0001`).
- Timestamps gravados com `serverTimestamp()`; exibição em `America/Fortaleza`.
- Toda operação concorrente em transação; nenhuma confirmação visual antes do commit.
- **`startedAt` e `endedAt` são a fonte definitiva da duração.** Nenhuma sessão guarda
  `durationSeconds` e nenhuma pessoa guarda `totalSeconds`.
- Histórico de sessões é imutável depois do encerramento.
- Nenhuma escrita corretiva após o commit: ou a transação inteira foi confirmada, ou nada mudou.

## 2. Coleções

### 2.1 `monitors/{uid}`

`name`, `email`, `active`, `createdAt`. Documento identificado pelo UID do Authentication,
criado e alterado **somente** no Console. O cliente lê apenas o próprio documento.

### 2.2 `people/{personId}`

| Campo | Tipo | Observação |
| --- | --- | --- |
| `type` | `student` \| `visitor` | Imutável |
| `name`, `nameNormalized` | string | Busca sem acento/caixa |
| `registration` | string \| null | Somente aluno; zeros à esquerda preservados |
| `visitorCode` | string \| null | Somente visitante; imutável |
| `course`, `courseShift` | string \| null | IDs do catálogo oficial |
| `academicPeriod` | number \| null | 1 a 10 |
| `active` | boolean | Pessoas não são excluídas |
| `lastAccessAt` | timestamp \| null | Projeção do último início de sessão |
| `lastLabId`, `lastPcNumber`, `lastSessionId` | string/number/null | Projeção do último acesso |
| `createdAt`, `updatedAt` | timestamp | Servidor |
| `createdBy`, `updatedBy` | string | UID do monitor |

**Não existem agregados de uso.** `accessCount` e `totalSeconds` foram eliminados: não há como
validar aritmética de duração dentro das Security Rules, e qualquer valor gravado pelo cliente
seria uma estimativa não verificável. Os totais da página de detalhes são calculados sobre o
histórico completo (ver §5).

Os campos `last*` são a única denormalização restante e existem para a tabela de Registros não
carregar o histórico de todas as pessoas. Eles só podem ser alterados na mesma transação que
**cria** a sessão correspondente (`lastSessionId` precisa apontar para um documento de sessão
que ainda não existia, com `startedAt`, `labId` e `pcNumber` idênticos).

### 2.3 `sessions/{sessionId}`

`personId`, `personName`, `personIdentifier`, `personAcademicSnapshot`
(`{type, course, academicPeriod, courseShift}`), `labId`, `computerId`, `pcNumber`,
`status` (`active` \| `closed`), `startedAt`, `endedAt`, `startedBy`, `endedBy`,
`createdAt`, `updatedAt`. A duração é sempre `endedAt - startedAt` (segundos, arredondado para
baixo) calculada na leitura.

O snapshot acadêmico é validado campo a campo contra o documento de `people` no momento do
início (tipo, curso, período, turno e identificador conforme o tipo) e permanece imutável.

Uma sessão encerrada não aceita nenhuma escrita: `durationSeconds` é rejeitado por
`keys().hasOnly(...)` e o histórico é definitivo.

### 2.4 `computers/{computerId}`

`labId`, `pcNumber`, `status` (`available` \| `occupied` \| `maintenance`),
`activeSessionId`, `lastMaintenanceEventId`, `updatedAt`, `updatedBy`. São exatamente 39
documentos: `delta_01`…`delta_15` (3×5) e `carnauba_01`…`carnauba_24` (4×6). Nenhum cliente cria
ou exclui computadores; a criação é administrativa e idempotente.

Transições permitidas (todas atômicas, validadas contra o estado anterior e posterior):

| De | Para | Exigência |
| --- | --- | --- |
| `available` | `occupied` | sessão **nova** ativa, com `startedAt = request.time` |
| `occupied` | `available` | sessão ativa correspondente encerrada no mesmo commit |
| `available` | `maintenance` | evento `entered` vinculado |
| `maintenance` | `available` | evento `exited` vinculado |

`occupied → maintenance`, `occupied → occupied` (troca de sessão) e qualquer estado repetido
são rejeitados.

### 2.5 `personKeys/{student_<matricula> | visitor_<VIS-XXXX>}`

`personId`, `kind`, `identifier`, `createdAt`. Criada na mesma transação de `people`; a edição
de matrícula cria a nova chave e exclui a antiga no mesmo commit. É o mecanismo transacional de
unicidade — a verificação visual no formulário é apenas conveniência. A chave de visitante só
pode ser criada junto com o contador que referencia aquele código e aquela pessoa.

### 2.6 `counters/visitorCode`

`value` (1 a 9999), `visitorCode` (`VIS-XXXX` correspondente), `personId` (visitante criado) e
`updatedAt`. O incremento é sempre `value + 1`, o código é obrigatoriamente
`visitorCodeFor(value)` e o par chave/pessoa precisa existir no mesmo commit. Reduções, saltos e
incrementos sem cadastro são rejeitados. Nenhum código é reutilizado.

### 2.7 `activePersons/{personId}`

`personId`, `sessionId`, `computerId`, `startedAt`. Criado no início e removido no encerramento,
na mesma transação do computador e da sessão. Impede sessões simultâneas da mesma pessoa,
inclusive em laboratórios diferentes, e a remoção exige sessão encerrada e computador liberado.

### 2.8 `maintenanceEvents/{eventId}`

`computerId`, `labId`, `pcNumber`, `action` (`entered` \| `exited`), `timestamp`, `actorUid`.

**Identificador auxiliar:** o ID do evento é gerado pelo SDK (`doc(collection(...)).id`) e
gravado em `computers/{id}.lastMaintenanceEventId`. As regras exigem que o evento exista no
caminho indicado por esse campo e que o computador tenha mudado de estado no mesmo commit. Isso
impede eventos fictícios, duplicados ou desvinculados, e impede manutenção sem evento. Um novo
token é obrigatório a cada transição.

### 2.9 `notes/{noteId}`

| Campo | Tipo | Validação |
| --- | --- | --- |
| `title` | string | De 1 a 100 caracteres, sem espaços nas extremidades |
| `body` | string | De 1 a 2.000 caracteres, sem espaços nas extremidades |
| `color` | string | `white`, `yellow`, `blue`, `green`, `lilac` ou `pink`. O formulário inicia em branco |
| `authorUid` | string | UID autenticado na criação. Imutável |
| `authorDisplayName` | string | Snapshot de `monitors/{uid}.name` na criação. Imutável |
| `createdAt` | timestamp | Horário do servidor na criação. Imutável |
| `updatedAt` | timestamp | Horário do servidor na criação e em cada edição |

O mural lê uma página por cursor, em ordem de `createdAt` decrescente, com desempate
pelo ID do documento na mesma direção. O repositório consulta até 21 documentos,
exibe 20 e usa o excedente para indicar se há uma página anterior na ordem cronológica.
O listener fica ativo apenas para a página em exibição e é encerrado ao sair do mural
ou trocar de página. A listagem aguarda um snapshot confirmado pelo servidor. A consulta
usa o índice padrão de `createdAt` e dispensa índice composto.

A criação lê o nome do monitor autorizado em transação. As regras exigem monitor ativo,
nome correspondente ao cadastro, autoria autenticada, campos exatos e timestamps iguais
ao horário da operação. A edição só altera título, conteúdo, cor e `updatedAt`. Edição e
exclusão exigem o autor ativo. O repositório verifica a versão ao confirmar essas operações,
para que uma edição concorrente não seja substituída ou excluída a partir de um formulário
antigo.

#### Validação e aprovação da etapa 10

**Testes automatizados.** Foram aprovados 235 testes. O comando `npm test`
aprovou 142, e `npm run test:rules` aprovou 93 no emulador. A cobertura emulada
inclui a sincronização entre dois monitores ativos e as restrições de leitura,
criação, edição e exclusão conforme a autorização e a autoria.

**Verificações manuais no Firebase real.** O responsável publicou as regras no
Firebase Console do projeto `sgmlab-uespi` e confirmou a criação de três anotações
com cores diferentes, a persistência após recarregar, a identificação automática
do autor e a exibição da data e da hora de criação. Na edição, confirmou a alteração
do título e da cor, a preservação da data original e a indicação de edição.
Também confirmou o cancelamento da exclusão, a exclusão mediante confirmação,
as mensagens de sucesso e a ordenação e apresentação visual dos cards. A identidade
visual e o funcionamento do módulo foram aprovados.

**Complemento da etapa 12B.** No Firebase real, o responsável confirmou o
compartilhamento e a persistência entre duas contas distintas e a exibição dos
controles de edição e exclusão somente para o autor. A sincronização simultânea
entre duas janelas continua sem verificação manual. A sincronização e as
restrições de autorização foram exercitadas no emulador.
Consulte o [registro de validação da etapa 12B](firebase-hosting.md#estado-da-preparação).

## 3. Concorrência e integridade

- **Cadastro de aluno**: transação lê `personKeys/student_<matricula>`; se existir, rejeita;
  senão cria a chave e a pessoa juntas.
- **Cadastro de visitante**: transação lê o contador, grava contador + chave + pessoa no mesmo
  commit. Como o contador só aceita `value + 1` vinculado ao cadastro, duas transações
  concorrentes disputam a mesma versão: uma confirma, a outra aborta e o SDK repete a leitura.
- **Início de sessão**: transação valida computador disponível, pessoa ativa, ausência de
  `activePersons/{personId}`; cria a sessão, ocupa o computador, grava o vínculo e atualiza
  apenas a projeção de último acesso da pessoa. Não há contador de uso.
- **Encerramento**: transação valida a sessão ativa do computador, grava `endedAt`, libera o
  computador e remove `activePersons`. **É a única escrita**: a duração e os totais são derivados
  dos timestamps. Uma falha de conexão antes do commit mantém a sessão ativa e a operação pode
  ser repetida sem duplicar nada.
- **Manutenção**: transação bloqueia computador ocupado, cria o evento e altera o estado com o
  token do evento.

## 4. Paginação do histórico individual

`watchPersonHistory` mantém um listener na primeira página (25 sessões mais recentes, ordenadas
por `startedAt DESC`). As páginas seguintes são lidas sob demanda com `startAfter(docSnapshot)`
até o fim do histórico — não existe limite de 100 sessões nem carregamento integral de uma vez.
A interface mantém a tabela paginada e o botão **Carregar mais sessões**.

## 5. Totais de utilização

`getPersonUsage` devolve `{person, history, accessCount, totalSeconds, totalsStatus}`:

- `accessCount`: agregação `count()` sobre `sessions` da pessoa (inclui a sessão em andamento).
- `totalSeconds`: soma das durações derivadas (`endedAt - startedAt`) das sessões encerradas.
  O cálculo lê até 50 páginas de 300 sessões, consultando um documento extra na última página.
  Se houver uma sessão adicional, retorna `totalSeconds: null` e
  `totalsStatus: "limit-exceeded"`. Os detalhes mantêm a contagem de acessos e o histórico
  paginado e sinalizam que o tempo acumulado está indisponível.

Os totais nunca são calculados a partir da página exibida e são recalculados quando o histórico
da pessoa muda.

## 6. Índices

`firestore.indexes.json` declara os índices compostos abaixo.

| Coleção | Campos | Uso |
| --- | --- | --- |
| `sessions` | `personId` ASC, `startedAt` DESC | Histórico individual (primeira página, páginas seguintes e varredura de totais) |
| `sessions` | `endedAt` ASC, `startedAt` ASC | Sessões anteriores que atravessam o início do período analítico (§10). |

As demais consultas são de campo único (automáticas): `sessions.status == active`,
`people` (coleção pequena), `computers` (39 documentos), `counters/visitorCode`.

## 7. Custos estimados (plano Spark)

| Operação | Leituras | Gravações |
| --- | --- | --- |
| Abrir a Home / um monitor conectado | 39 computadores + pessoas + sessões ativas + contador (listeners) | 0 |
| Cadastrar aluno | 2 (chave; conflito raro +1) | 2 (pessoa + chave) |
| Cadastrar visitante | 3 (contador + chave; repetição eventual) | 3 (contador + chave + pessoa) |
| Iniciar sessão | 3 (computador, pessoa, vínculo) | 4 (sessão, computador, vínculo, pessoa) |
| Encerrar sessão | 3 (computador, sessão, vínculo) | 2 (sessão + computador) |
| Manutenção | 1 | 2 (evento + computador) |
| Abrir detalhes de uma pessoa | 1 pessoa + 25 sessões + `count()` + até 15.001 leituras de sessões (cálculo e detecção de excesso) | 0 |

O encerramento deixou de ter a segunda operação de consolidação: menos leituras e gravações e
nenhuma janela de inconsistência. A varredura de totais individuais ocorre apenas na página
de detalhes da pessoa aberta.

## 8. Segurança

`firestore.rules` nega por padrão, exige `monitors/{uid}.active == true` e valida campos,
autoria, transições de estado e operações atômicas com `getAfter`/`existsAfter` (estado
posterior) e `get`/`exists` (estado atual). Nenhum cliente cria/edita autorizações, computadores,
chaves fora das transações previstas, agregados ou sessões encerradas.

A gravação da projeção em `people` e a criação em `sessions` exigem uma à outra.
A regra de criação compara os quatro campos de último acesso no mesmo `getAfter` da
pessoa usado para validar o snapshot cadastral.

O Firestore permite 10 chamadas de acesso por escrita e 20 no conjunto de uma transação
ou lote. A tabela resume os documentos envolvidos. O Firestore pode reutilizar chamadas
ao mesmo documento e estado. Os inícios legítimos de aluno e visitante são testados no emulador:

| Operação | Documentos acessados |
| --- | --- |
| Início de sessão | monitor (2), pessoa, computador, vínculo, sessão = 6 |
| Encerramento | monitor (2), computador, sessão, vínculo = 5 |
| Cadastro de visitante | monitor (2), contador, chave, pessoa = 5 |
| Manutenção | monitor (2), computador (antes/depois), evento = 5 |

## 9. Limitações conhecidas

- O SDK cliente não lê o horário do servidor dentro da transação. Por isso nenhum total é
  gravado: toda duração é derivada de `startedAt`/`endedAt`, já confirmados pelo servidor.
- O tempo acumulado exige leitura das sessões da pessoa, inclusive da sessão em andamento
  se houver. O cálculo é limitado a 15.000 sessões, com até uma leitura extra para detectar
  excesso. A contagem e as páginas da varredura usam consultas separadas, cada uma com seu
  próprio instante de leitura.
- Campos legados em pessoas e sessões ativas podem bloquear atualizações. Consulte o
  [procedimento administrativo](firebase-setup.md#32-compatibilidade-e-migração-de-campos-legados).
- Não há exclusão de pessoas, sessões ou eventos, conforme o escopo.
- `accessCount` reflete a contagem de sessões (inclusive em andamento), não um contador
  persistido.


## 10. Análise de utilização — etapa 08A

O domínio em `src/domain/analytics` recebe filtros e sessões e produz um único objeto de
indicadores para Dashboard e PDF. O repositório `createFirestoreAnalyticsRepository().load(filters)`
lê o Firestore com a sessão autenticada e aplica o domínio. Os dados continuam protegidos
pelas regras de leitura de `sessions` para monitores ativos.

### Filtros e calendário

- `period` recebe `{ kind, date }` para `week`, `month` e `semester`, ou
  `{ kind: "custom", startDate, endDate }`. As datas seguem `AAAA-MM-DD`.
  A semana começa na segunda-feira, o mês é civil e a data final personalizada é inclusiva
  na entrada. Os cálculos usam a meia-noite de Fortaleza e o fim exclusivo do dia seguinte.
  As faixas de relógio seguem o calendário contemporâneo de `America/Fortaleza`, sem
  transições de horário de verão no histórico operacional do SGMLab.
- `labId` e `course` são opcionais. O curso vem de `personAcademicSnapshot.course`.
  Uma sessão sem esse campo conta em relatórios sem filtro de curso.
- `usageShift` seleciona um turno configurado por horário de utilização. `timeRange`
  recebe `{ start, end }` em `HH:mm`. Ambas as faixas são recorrentes por dia local e
  sua interseção é aplicada. Um fim anterior ao início cruza a meia-noite. `24:00`
  pode ser usado como limite final.
- `analyticsCalendar` centraliza os recortes analíticos do SGMLab. Os semestres são
  janeiro a junho e julho a dezembro. Os turnos são manhã [06h, 12h), tarde [12h, 18h)
  e noite [18h, 00h). A madrugada compõe a utilização geral com todos os turnos
  selecionados, sujeita aos demais filtros. Esses cortes servem à análise. O calendário
  acadêmico e os horários de funcionamento oficiais seguem critérios próprios.

### Metodologia e resultados

A contagem de acessos, os usuários distintos e as distribuições por dia e laboratório
usam o início da sessão. A duração usa o trecho encerrado que intersecta o período e as
faixas de relógio, inclusive quando a sessão começou antes do recorte. A média divide
esse total pelas sessões distintas com duração positiva no recorte. A unidade é
milissegundos, inclusive as frações recebidas do Firestore. Em caso de denominador
zero, a média e os percentuais de acesso são zero.

O Dashboard formata cada duração agregada para o segundo inteiro mais próximo. O
formatador `formatAnalyticsDuration` também pode ser reutilizado nos relatórios PDF.
O arredondamento é aplicado depois dos cálculos, de modo que a soma das durações
exibidas por computador ou por faixa horária pode diferir ligeiramente do total exibido,
mesmo quando os valores brutos coincidem.

O tempo de utilização é distribuído pelas 24 horas locais. As séries semanais e mensais
incluem períodos vazios e distribuem os acessos pelo início e o tempo pelo trecho em cada
grupo. O ranking traz até cinco computadores por tempo, com desempate por ID do
laboratório e número do PC. Não há métrica de ocupação. O motor deduplica pelo ID da
sessão e prioriza a versão encerrada com duração válida.

### Agregados para o PDF

- O motor agrupa por curso apenas sessões de alunos identificados pelo
  `personAcademicSnapshot.type`. Cursos ausentes ou fora do catálogo aparecem
  como curso não identificado. Visitantes ficam fora da distribuição por curso.
  Sessões sem tipo reconhecido entram na categoria tipo não identificado.
- Por curso e por tipo, os acessos e as pessoas distintas são contados pelas
  sessões iniciadas dentro do recorte. O tempo inclui os trechos elegíveis
  de sessões encerradas, mesmo se a sessão começou antes. Uma pessoa com
  snapshots de cursos diferentes pode contar uma vez em cada curso em que
  iniciou sessão. Somar as contagens por curso ou tipo pode contar a mesma
  pessoa mais de uma vez. O indicador global deduplica por pessoa no recorte.
- A distribuição por turno conta acessos pelo horário local de início e
  atribui a duração a cada faixa percorrida. Contribuições de 00h a 06h
  aparecem à parte e reconciliam com os totais. Os turnos são convenções
  analíticas e a madrugada continua sem opção de filtro no Dashboard.
- A série para relatórios usa semanas em um único mês e meses quando o recorte
  abrange vários meses. Marca períodos parciais pelas datas do filtro e respeita
  os limites e filtros existentes. O motor também conserva a lista completa
  de computadores empatados na liderança, além do ranking de até cinco.
- A consulta reaproveita os documentos já recuperados, incluindo do snapshot
  apenas curso e tipo. O PDF recebe os agregados e trabalha sem nomes,
  matrículas ou identificadores de pessoas.

### Consultas e estados

1. `startedAt >= início` e `startedAt < fim`, ordenados por `startedAt ASC`.
   Usa o índice automático de campo único.
2. `endedAt > início` e `startedAt < início`, ordenados por `endedAt ASC` e
   `startedAt ASC`. Recupera sobreposições anteriores sem ler documentos que não
   possam contribuir com tempo no período. Requer índice composto na coleção
   `sessions`, escopo `COLLECTION`, campos `endedAt ASCENDING` e
   `startedAt ASCENDING`. A definição está versionada em `firestore.indexes.json`. O responsável
   confirmou a criação e a ativação desse índice no projeto `sgmlab-uespi`
   antes da etapa 08B. O emulador valida consultas e permissões. A etapa 12B
   não realizou nova conferência no Firebase real.

As duas consultas têm conjuntos disjuntos por `startedAt` e usam leituras do servidor,
páginas de até 250 documentos e cursor pela última referência de snapshot. O limite
combinado é de 15.000 documentos mais uma leitura para detectar excesso. Curso,
laboratório e faixas horárias são aplicados em memória. Períodos amplos podem atingir
o limite mesmo com esses filtros. As páginas são leituras separadas e podem observar
mudanças concorrentes, como o encerramento de uma sessão durante a consulta.

`load(filters, { onStateChange })` emite `loading` e o estado final. A promessa também
retorna o estado final. `ready` e `empty` incluem `analytics`. `empty` significa zero
acessos e zero duração após aplicar os filtros. `incomplete` informa o limite excedido,
e `error` informa o código da falha, incluindo `permission-denied` e
`failed-precondition`. Esses dois estados não incluem indicadores.

### Validação das etapas 08B e 08B.1

**Testes automatizados.** Na validação final da 08B.1, `npm test` aprovou 109 testes e
`npm run test:rules` aprovou 66 testes no emulador. Os testes do Dashboard exercitam o
período padrão, a aplicação e a limpeza dos filtros, os recortes semanais, semestrais
e personalizados, o tratamento de filtros inválidos e a rejeição de respostas obsoletas.
Os 20 testes do motor cobrem filtros combinados, limites dos turnos e semestres,
madrugada e passagem pela meia-noite. Eles também passaram com o processo nos fusos
`Asia/Tokyo` e `America/Los_Angeles`. Os testes do formatador cobrem o arredondamento
de apresentação. O emulador confirmou que
frações de milissegundo dos timestamps são preservadas ao dividir uma duração na
meia-noite de Fortaleza.

**Verificações manuais confirmadas.** O responsável pelo projeto aprovou visualmente
o Dashboard e o refinamento da 08B.1. A conferência no Firebase real confirmou a
consistência entre os indicadores do Dashboard e o histórico individual de utilização.
Os casos específicos de filtro e de fronteiras temporais acima descrevem a cobertura
automatizada.
