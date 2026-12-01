# SGMLab — UESPI

Aplicação web em React e JavaScript para o gerenciamento e monitoramento dos laboratórios da UESPI, Campus Parnaíba.

## Desenvolvimento local

Use Node.js 22.22.2 ou posterior na linha 22, Node.js 24.15.0 ou posterior na linha 24, ou Node.js 26 ou superior. Para os testes no emulador, disponibilize Java 21 no PATH.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Preencha `.env.local` com a configuração pública do app Web Firebase antes de usar o login. O Vite mostra a URL local no terminal. `npm start` é um alias do servidor de desenvolvimento.

| Comando | Ação |
| --- | --- |
| `npm run build` | Gera o bundle de produção em `dist/`. |
| `npm run preview` | Serve localmente o build já gerado. |
| `npm run lint` | Executa o ESLint. |
| `npm test` | Executa os testes da aplicação. |
| `npm run test:rules` | Executa testes de regras e integração no emulador do Firestore com o projeto isolado `demo-sgmlab`. |

Consulte a [especificação técnica](SGMLab_Especificacao_Tecnica.md), as [orientações de desenvolvimento](AGENTS.md), a [estrutura do Firestore](docs/firestore-structure.md), a [documentação dos relatórios PDF](docs/pdf-reports.md) e o [procedimento de publicação](docs/firebase-hosting.md).
