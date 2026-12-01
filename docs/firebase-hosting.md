# Publicação no Firebase Hosting

O Firebase Hosting serve `dist/` a partir da configuração versionada em `firebase.json`. Arquivos existentes, incluindo os assets com hash do Vite, são servidos diretamente. As demais rotas resolvem para `index.html` para o BrowserRouter interpretar a URL. Arquivos ocultos, dependências e mapas de código-fonte são excluídos.

## Preparar e validar o build

1. Execute `npm ci` com a versão de Node indicada no README.
2. Copie `.env.example` para `.env.local`. Preencha `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID` e `VITE_FIREBASE_APP_ID` com os valores públicos do app Web pelo Firebase Console. Confirme que `VITE_FIREBASE_PROJECT_ID` é `sgmlab-uespi`. Mantenha credenciais administrativas fora dos arquivos Vite e de `dist/`.
3. Confira que `VITE_FIREBASE_AUTH_EMULATOR_HOST` e `VITE_FIREBASE_FIRESTORE_EMULATOR_HOST` estão vazias ou ausentes nos arquivos carregados no modo produção e no ambiente do terminal. Variáveis do terminal têm precedência. O Vite também pode carregar `.env.production` e `.env.production.local`; confira seus valores efetivos.
4. Execute `npm run build`. Confira os arquivos de `dist/` e sirva o build com `npm run preview`. Abra e recarregue `/login`, `/dashboard`, `/registros`, `/anotacoes` e `/ajuda` diretamente. Verifique resposta HTML e carregamento do JavaScript em uma aba de rede. Com um ambiente autorizado, confira que o cliente usa os serviços Web do projeto em vez de hosts de emulador.

## Publicar somente Hosting após autorização

1. Confirme no Firebase Console que o projeto de destino é `sgmlab-uespi`, o mesmo ID declarado em `.firebaserc`. Confirme o site de Hosting e verifique em Authentication → Configurações → Domínios autorizados se o domínio definitivo está autorizado quando exigido pela configuração de autenticação.
2. Com o build validado e a CLI autenticada em uma conta autorizada, execute `npx firebase deploy --only hosting --project sgmlab-uespi`.
3. No domínio definitivo, repita as verificações de rotas diretas e atualização da página. Confira redirecionamento de rotas protegidas, login, logout, abertura de detalhes e download de PDF. Confirme a versão servida e a ausência de erros de configuração ou MIME dos assets.

## Reverter uma publicação

No Firebase Console do projeto `sgmlab-uespi`, abra Hosting e localize o histórico de versões do site. Selecione a versão anterior estável e use a ação de rollback. Depois, confirme a versão servida e repita as verificações de rotas e login. O rollback de Hosting restaura os arquivos estáticos da versão selecionada.

## Estado da preparação

A etapa 12B foi aprovada pelo responsável. No emulador de Hosting, seis rotas diretas retornaram o HTML da SPA e o asset do Vite foi servido com o tipo JavaScript. A publicação e a validação no domínio definitivo permanecem pendentes.

### Validação manual no Firebase real

O responsável confirmou a autenticação, a identificação de alunos e visitantes, o início e o encerramento de sessões, o cadastro contextual, a consulta de registros e históricos, o Dashboard e a geração e o download de PDF. A identidade visual foi preservada e não foram observadas regressões nos fluxos conferidos.

O PDF conferido teve seis páginas e apresentou 2 acessos, 2 usuários distintos, 1 min 53 s de utilização, média exibida de 57 s, 1 acesso em cada laboratório, 1 aluno e 1 visitante. O responsável confirmou a consistência matemática dos indicadores.

Com duas contas distintas, o responsável confirmou a identificação individual, o compartilhamento e a persistência das anotações e a exibição dos controles de edição e exclusão somente para o autor. Ao alterar `active` para `false` com a sessão aberta, a interface foi bloqueada automaticamente e exibiu a mensagem de acesso não autorizado. Os dados deixaram de ser exibidos. O teste se limitou à interface visível. A sincronização simultânea entre duas janelas permanece sem verificação manual, pois o preview não permitiu manter as duas contas abertas ao mesmo tempo.

### Validação automatizada

Foram aprovados 164 testes de aplicação e 95 testes de segurança e integração no emulador, totalizando 259. As suítes cobrem separadamente a sincronização e as permissões de anotações e a revogação de autorização. Lint, build e `git diff --check` passaram. `npm audit --omit=dev` reportou zero vulnerabilidades. As regras, os índices, o esquema do Firestore e as dependências foram preservados.

### Situação dos achados

| Achado | Situação |
| --- | --- |
| A12A-01 | Resolvido. Busca por matrícula ou VIS com invalidação de respostas anteriores, tratamento de falhas e bloqueio de confirmações duplicadas. |
| A12A-02 | Parcialmente resolvido. Hosting configurado e rotas validadas no emulador. Publicação, domínio autorizado e validação no domínio definitivo seguem pendentes. |
| A12A-03 | Resolvido. Detalhes distinguem carregamento, ausência confirmada e falhas de leitura ou autorização. |
| A12A-04 | Resolvido. Validações cadastrais alinhadas aos limites existentes no Firestore. |
| A12A-05 | Resolvido. Revogação em sessão aberta coberta por testes. Bloqueio automático e remoção dos dados da interface confirmados manualmente. |
| A12A-09 | Resolvido. Backups e artefatos excluídos do Git e documentação técnica atualizada. |

### Achados adiados

- **A12A-06 · Volume de leituras.** Medir o custo e a latência sob volume representativo antes de alterar a paginação, os limites ou a distribuição das consultas.
- **A12A-07 · Ferramentas de desenvolvimento.** A auditoria 12A localizou os avisos na árvore de desenvolvimento. Avaliar atualizações separadamente e validar a compatibilidade da CLI e do emulador.
- **A12A-08 · Bundle inicial.** Medir o carregamento em rede e equipamento representativos antes de dividir rotas. O gerador de relatórios continua carregado sob demanda.
