# SGMLab — Configuração manual do Firebase

Projeto: **SGMLab-UESPI** (`sgmlab-uespi`), plano Spark, autenticação por e-mail e senha,
Cloud Firestore `(default)` em `southamerica-east1`.

A aplicação já autentica e autoriza monitores e persiste os dados operacionais no Cloud
Firestore. As regras e os índices desta etapa precisam ser publicados manualmente, e os 39
computadores inicializados uma única vez, antes do uso no projeto real.

## 1. Variáveis de ambiente

1. Copie `.env.example` para `.env.local` na raiz do projeto.
2. No console do Firebase, em **Configurações do projeto → Seus apps → Web**, copie o objeto
   `firebaseConfig` e preencha:

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

3. `.env.local` está no `.gitignore` e não deve ser versionado. As variáveis `VITE_*` são
   incorporadas ao bundle: identificam o projeto público, não protegem segredos.
4. Reinicie o servidor de desenvolvimento após alterar o arquivo.

Sem essas variáveis a tela de login exibe o aviso de configuração incompleta e mantém o botão
Entrar desabilitado.

## 2. Primeiro monitor autorizado

1. Em **Authentication → Users**, confirme a conta de monitor de teste e copie o **UID**.
2. Em **Firestore Database → Iniciar coleção**, crie a coleção `monitors`.
3. Document ID: o UID copiado.
4. Campos:
   - `name` (string): nome exibido na sidebar;
   - `active` (boolean): `true` para autorizar;
   - `email` (string, opcional): apenas exibição.
5. Para revogar o acesso, altere `active` para `false` (ou remova o documento).

Sem esse documento, a conta autentica mas vê a tela **Acesso não autorizado**.

## 3. Regras de segurança

As regras versionadas estão em `firestore.rules`. **Não publique sem autorização.** Depois de
aprovadas, a publicação pode ser feita pelo console (Firestore → Regras) ou por:

```bash
npx firebase deploy --only firestore:rules --project sgmlab-uespi
```

As regras desta etapa liberam operações apenas para monitores com `active: true`, validam campos,
snapshots acadêmicos, transições de estado e o vínculo entre evento de manutenção e computador, e
mantêm `monitors`, computadores e coleções desconhecidas protegidos. Não há agregados de duração
persistidos: `accessCount`, `totalSeconds` e `durationSeconds` são rejeitados pelas regras.
O início de sessão exige que o documento da pessoa seja atualizado com os dados desse
último acesso no mesmo commit. Se houver dados de uma versão anterior, verifique a
compatibilidade antes de publicar, conforme a seção 3.2. Publique também os índices:

```bash
npx firebase deploy --only firestore:indexes --project sgmlab-uespi
```

## 3.1 Inicialização dos 39 computadores (uma única vez)

O script é idempotente: cria somente os documentos ausentes, nunca sobrescreve estados e não é
chamado pelo aplicativo. Cada computador recebe também `lastMaintenanceEventId: null`, o
identificador auxiliar usado pelas regras para vincular evento e transição de manutenção.
Documentos criados por uma versão anterior (sem esse campo) continuam aceitos, porque as regras
usam valor padrão `null`; o campo passa a existir na primeira manutenção.

```bash
gcloud auth application-default login   # credenciais administrativas locais
GCLOUD_PROJECT=sgmlab-uespi npm run seed:labs -- --dry-run   # confira o plano
GCLOUD_PROJECT=sgmlab-uespi npm run seed:labs
```

Alternativa sem `gcloud`: defina `GOOGLE_APPLICATION_CREDENTIALS` apontando para um arquivo de
conta de serviço **fora do repositório** (o `.gitignore` bloqueia `*serviceAccount*.json`).
Não é necessário habilitar o plano Blaze.

Para validar no emulador (sem credenciais):

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-sgmlab npm run seed:labs
```

## 3.2 Compatibilidade e migração de campos legados

As regras validam as chaves do documento resultante. A leitura de documentos legados
continua autorizada para monitores ativos. A edição cadastral e o início de sessão pelo
aplicativo falham enquanto o documento em `people` retiver `accessCount` ou `totalSeconds`.
Uma sessão ativa que retenha `durationSeconds` também não pode ser encerrada pelo aplicativo.
Sessões já encerradas continuam legíveis e imutáveis para clientes. O aplicativo ignora
`durationSeconds` e deriva a duração de `startedAt` e `endedAt`.

Se o inventário encontrar campos legados que bloqueiam operações:

1. Confirme o projeto e o banco de destino e faça um backup verificável dos documentos
   afetados, com acesso restrito. Teste a limpeza no emulador com dados representativos.
2. Em janela de manutenção, faça um inventário administrativo somente leitura e revise
   o plano de remoção. Identifique pessoas com qualquer um dos dois campos antigos
   e sessões ativas com `durationSeconds`, inclusive se o valor for
   `null`. Confira também se as sessões ativas têm o vínculo correspondente em
   `activePersons` e no computador.
3. Com autorização e credenciais administrativas, use o Admin SDK para remover apenas
   `people.accessCount`, `people.totalSeconds` e `sessions.durationSeconds` das sessões ativas,
   usando `FieldValue.delete()` com atualização parcial. Use a precondição `lastUpdateTime`
   obtida do snapshot inventariado e revise conflitos antes de tentar novamente. Conserve
   IDs, referências, projeções, autoria, timestamps e demais campos. Sessões encerradas
   podem permanecer intactas.
4. Repita o inventário, confira se os vínculos e os timestamps foram preservados e valide
   edição, início e encerramento no emulador antes da liberação. Se existirem sessões
   gravadas pelas regras anteriores, confira se a projeção de último acesso corresponde
   à sessão mais recente de cada pessoa afetada. A regra nova protege os próximos inícios.

Sem os campos legados que bloqueiam operações, a limpeza é dispensável.

## 4. Verificação do login e da operação

1. `npm run dev` e abra a aplicação.
2. Entre com a conta de monitor criada no Firebase Authentication.
3. Confirme que a Home abre, que a sidebar mostra o nome do documento `monitors/{uid}` e que
   nenhuma tela operacional aparece antes da verificação.
4. Clique em **Sair** e confirme o retorno para `/login`.
5. Tente abrir `/registros` sem sessão: deve redirecionar para `/login`.
6. Desative o monitor (`active: false`) e confirme a tela de acesso não autorizado.
7. Confirme que a Home mostra os 39 computadores sincronizados e que o rodapé indica
   "Dados sincronizados com o Cloud Firestore em tempo real".
8. Cadastre um aluno de teste, inicie uma sessão em um PC e confira a linha em Registros (que
   mostra o último acesso) e o "Em andamento" nos detalhes; encerre a sessão e confirme a
   duração exibida e os totais da página de detalhes.
9. Confira que a página de detalhes mostra "Total de acessos" e "Tempo total acumulado"
   calculados sobre todo o histórico, e que o botão "Carregar mais sessões" aparece quando há
   mais de 25 sessões.
10. Abra a aplicação em duas janelas com o mesmo monitor e confirme que o estado dos PCs muda
    nas duas sem recarregar.
11. Teste manutenção em um PC livre, a recusa em ocupar um PC em manutenção e a recusa de
    iniciar uma segunda sessão para a mesma pessoa. Confirme que o evento aparece em
    `maintenanceEvents` com o mesmo ID gravado em `computers/{id}.lastMaintenanceEventId`.
12. Somente depois dessas verificações remova os dados sintéticos do ambiente real, se houver.

### 4.1 Validação funcional da etapa 07B.3

A validação manual no Firebase real confirmou que a tela de detalhes individuais exibe
corretamente o total de acessos, o tempo acumulado e o histórico de utilização para
pessoas com sessões já registradas.

O repositório passou a publicar um novo snapshot ao notificar mudanças no histórico
e nos totais, permitindo que o React atualize a tela após as consultas. A interface
distingue o carregamento inicial, o histórico vazio confirmado pelo servidor e as falhas
de leitura. A correção dispensou mudanças nas regras e no índice composto de sessões.

## 5. Emulador local e testes de regras

Requisitos: Java 21+ e as dependências de desenvolvimento instaladas.

```bash
npm run test:rules
```

O comando inicia apenas o emulador do Firestore (porta 8080) com `firestore.rules`, executa
`tests/rules` (Security Rules) e `tests/integration` (repositório, concorrência, seed dos 39
computadores) e encerra o emulador. Nenhum dado real é utilizado.

Para desenvolvimento com emuladores, defina em `.env.local`:

```
VITE_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
VITE_FIREBASE_FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
```

e execute `npx firebase emulators:start --only auth,firestore --project demo-sgmlab`.
Mantenha essas variáveis vazias em produção.
