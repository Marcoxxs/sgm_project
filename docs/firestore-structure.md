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

Reservada para a etapa de Anotações; permanece bloqueada pelas regras atuais (coleção
desconhecida) até ser implementada.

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

`firestore.indexes.json` declara o único composto necessário:

| Coleção | Campos | Uso |
| --- | --- | --- |
| `sessions` | `personId` ASC, `startedAt` DESC | Histórico individual (primeira página, páginas seguintes e varredura de totais) |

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
nenhuma janela de inconsistência. A varredura de totais é a única leitura proporcional ao
histórico e acontece apenas na página de detalhes da pessoa aberta.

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
