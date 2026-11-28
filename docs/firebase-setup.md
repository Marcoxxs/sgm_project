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

As regras desta etapa liberam operações apenas para monitores com `active: true`, validam
campos e transições e mantêm `monitors`, computadores e coleções desconhecidas protegidos.
Publique também os índices:

```bash
npx firebase deploy --only firestore:indexes --project sgmlab-uespi
```

## 3.1 Inicialização dos 39 computadores (uma única vez)

O script é idempotente: cria somente os documentos ausentes, nunca sobrescreve estados e não é
chamado pelo aplicativo.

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
8. Cadastre um aluno de teste, inicie uma sessão em um PC e confira a linha em Registros e o
   "Em andamento" nos detalhes; encerre a sessão e confirme a duração.
9. Abra a aplicação em duas janelas com o mesmo monitor e confirme que o estado dos PCs muda
   nas duas sem recarregar.
10. Teste manutenção em um PC livre, a recusa em ocupar um PC em manutenção e a recusa de
    iniciar uma segunda sessão para a mesma pessoa.
11. Somente depois dessas verificações remova os dados sintéticos do ambiente real, se houver.

## 5. Emulador local e testes de regras

Requisitos: Java 11+ e as dependências de desenvolvimento instaladas.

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
