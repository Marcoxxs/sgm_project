# SGMLab — Estrutura do Cloud Firestore (PROMPT 07B)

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
- Histórico de sessões nunca é apagado nem alterado, exceto o fechamento e a duração derivada.
- Leituras em tempo real apenas para o que é exibido; histórico individual limitado.

## 2. Coleções

### 2.1 `monitors/{uid}`

`name`, `email`, `active`, `createdAt`. Documento identificado pelo UID do Authentication,
criado e alterado **somente** no Console. O cliente lê apenas o próprio documento.

### 2.2 `people/{personId}`

| Campo | Tipo | Observação |
| --- | --- | --- |
| `type` | `student` \| `visitor` | |
| `name`, `nameNormalized` | string | Busca sem acento/caixa |
| `registration` | string \| null | Somente aluno; zeros à esquerda preservados |
| `visitorCode` | string \| null | Somente visitante; imutável |
| `course`, `courseShift` | string \| null | IDs do catálogo oficial |
| `academicPeriod` | number \| null | 1 a 10 |
| `active` | boolean | Pessoas não são excluídas |
| `accessCount` | number | Agregado mantido na transação de início |
| `totalSeconds` | number | Soma de sessões encerradas |
| `lastAccessAt` | timestamp \| null | Último início de sessão |
| `lastLabId`, `lastPcNumber`, `lastSessionId` | string/number/null | Último acesso para Registros |
| `createdAt`, `updatedAt` | timestamp | Servidor |
| `createdBy`, `updatedBy` | string | UID do monitor |

Os campos agregados existem para a tabela de Registros não precisar carregar o histórico de
todas as pessoas. A duração exibida no histórico é sempre recalculada a partir de
`startedAt`/`endedAt`.

### 2.3 `sessions/{sessionId}`

`personId`, `personName`, `personIdentifier`, `personAcademicSnapshot`
(`{type, course, academicPeriod, courseShift}`), `labId`, `computerId`, `pcNumber`,
`status` (`active` \| `closed`), `startedAt`, `endedAt`, `startedBy`, `endedBy`,
`createdAt`, `updatedAt` e, após o fechamento confirmado, `durationSeconds`
(conveniência recalculável). Sessões encerradas são imutáveis fora do registro da duração.

### 2.4 `computers/{computerId}`

`labId`, `pcNumber`, `status` (`available` \| `occupied` \| `maintenance`),
`activeSessionId`, `updatedAt`, `updatedBy`. São exatamente 39 documentos:
`delta_01`…`delta_15` (3×5) e `carnauba_01`…`carnauba_24` (4×6). Nenhum cliente cria ou exclui
computadores; a criação é administrativa e idempotente.

### 2.5 `personKeys/{student_<matricula> | visitor_<VIS-XXXX>}`

`personId`, `kind`, `identifier`, `createdAt`. Criada na mesma transação de `people`; a edição
de matrícula cria a nova chave e exclui a antiga no mesmo commit. É o mecanismo transacional de
unicidade — a verificação visual no formulário é apenas conveniência.

### 2.6 `counters/visitorCode`

`value` (número entre 1 e 9999) e `updatedAt`. O próximo VIS é lido e incrementado em transação
junto com a pessoa e a chave. Nenhum código é reutilizado; a quantidade de documentos nunca é
usada como gerador.

### 2.7 `activePersons/{personId}`

`personId`, `sessionId`, `computerId`, `startedAt`. Criado no início e removido no encerramento,
na mesma transação do computador e da sessão. Impede sessões simultâneas da mesma pessoa,
inclusive em laboratórios diferentes.

### 2.8 `maintenanceEvents/{eventId}`

`computerId`, `labId`, `pcNumber`, `action` (`entered` \| `exited`), `timestamp`, `actorUid`.
Criado junto com a mudança de estado do computador; base histórica para disponibilidade.

### 2.9 `notes/{noteId}`

Reservada para a etapa de Anotações; permanece bloqueada pelas regras atuais (coleção
desconhecida) até ser implementada.

## 3. Concorrência e integridade

- **Cadastro de aluno**: transação lê `personKeys/student_<matricula>`; se existir, rejeita;
  senão cria a chave e a pessoa juntas.
- **Cadastro de visitante**: transação lê o contador, calcula o próximo VIS, confere a chave do
  candidato, grava contador + chave + pessoa. Se dois monitores calcularem o mesmo código, a
  chave duplicada faz o commit falhar e o repositório relê o contador e repete (até 5 vezes),
  emitindo códigos distintos.
- **Início de sessão**: transação valida computador disponível, pessoa ativa, ausência de
  `activePersons/{personId}`; cria a sessão, ocupa o computador, grava o vínculo da pessoa e
  incrementa os agregados.
- **Encerramento**: transação valida a sessão ativa do computador, grava `endedAt`, libera o
  computador e remove `activePersons`. Depois do commit, relê o documento confirmado e registra
  `durationSeconds` e o total da pessoa a partir dos timestamps do servidor.
- **Manutenção**: transação bloqueia computador ocupado, grava o evento e altera o estado.

## 4. Índices

`firestore.indexes.json` declara o único composto necessário:

| Coleção | Campos | Uso |
| --- | --- | --- |
| `sessions` | `personId` ASC, `startedAt` DESC | Histórico individual (limite de 100) |

As demais consultas são de campo único (automáticas): `sessions.status == active`,
`people` (coleção pequena), `computers` (39 documentos), `counters/visitorCode`.

## 5. Custos estimados (plano Spark)

| Operação | Leituras | Gravações |
| --- | --- | --- |
| Abrir a Home / um monitor conectado | 39 computadores + pessoas + sessões ativas + contador (listeners) | 0 |
| Cadastrar aluno | 2 (chave; conflito raro +1) | 2 (pessoa + chave) |
| Cadastrar visitante | 3 (contador + chave; repetição eventual) | 3 (contador + chave + pessoa) |
| Iniciar sessão | 3 (computador, pessoa, vínculo) | 4 (sessão, computador, vínculo, agregados) |
| Encerrar sessão | 4 + 2 na consolidação | 2 + 2 na consolidação |
| Manutenção | 1 | 2 (evento + computador) |
| Abrir detalhes de uma pessoa | 1 pessoa + até 100 sessões | 0 |

O total mensal depende do uso; nenhuma consulta faz varredura completa de `sessions`.

## 6. Segurança

`firestore.rules` nega por padrão, exige `monitors/{uid}.active == true` para qualquer operação
operacional e valida campos, autoria, transições de estado e operações atômicas com
`getAfter()`/`existsAfter()`. Consulte o próprio arquivo para o texto integral. Nenhum cliente
cria/edita autorizações, computadores, chaves fora das transações previstas ou sessões
encerradas.

## 7. Limitações conhecidas

- O client SDK não lê o horário do servidor dentro da transação. Por isso `durationSeconds` e
  `totalSeconds` são consolidados logo após o commit, a partir do documento confirmado; se essa
  consolidação falhar, a sessão já está encerrada com horários do servidor e a duração continua
  correta na leitura, mas o total agregado pode ficar defasado até um novo fechamento.
- O histórico individual é carregado com limite de 100 sessões mais recentes; paginação por
  cursor fica para uma etapa futura se o volume exigir.
- Não há exclusão de pessoas, sessões ou eventos, conforme o escopo.
