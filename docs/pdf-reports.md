# Relatórios institucionais em PDF

## Etapa 09A

O relatório A4 é gerado no navegador com `pdf-lib` 1.17.1 (MIT). A biblioteca
permite posicionar texto selecionável e formas vetoriais em pontos, criar páginas sob demanda
e gerar os bytes localmente. As fontes padrão Helvetica e Helvetica Bold fornecem os
caracteres do português sem carregar fontes externas. A composição usa o conjunto de
caracteres WinAnsi. O jsPDF também oferece uma API de coordenadas, mas tem integrações
opcionais de captura e conversão de HTML dispensáveis para este projeto. O React-pdf
oferece composição declarativa e quebras automáticas, com uma pilha maior de renderização
e layout.

### Contrato

`generateInstitutionalReport({ applied, issuedAt, synthetic })` recebe em `applied`
o par `{ filters, result }` da mesma consulta concluída. Na integração da 09C,
use `settled.request.filters` e `settled.result` do Dashboard depois de confirmar que
`settled.request` é o recorte em exibição. Os campos que o usuário ainda está editando
ficam fora desse par.

A preparação aceita os estados `ready` e `empty` e valida as métricas e séries
analíticas esperadas. Os estados de carregamento, erro e resultado incompleto são
rejeitados. O relatório mantém uma cópia dos campos agregados, sem identificadores
pessoais. As convenções temporais vêm do calendário analítico, e os horários de emissão,
os limites semifechados e as datas exibidas usam `America/Fortaleza`. Os valores brutos
continuam em milissegundos. O formatador do Dashboard arredonda somente na apresentação
para o segundo mais próximo.

`issuedAt` é um instante em milissegundos e, quando omitido, usa a hora da geração.
`synthetic: true` marca a capa, os rodapés e os metadados da demonstração. A função
retorna `{ bytes, filename }`, que `downloadInstitutionalReport` pode salvar localmente.
O repositório Firestore fica fora do fluxo. O renderizador é importado sob demanda, e o
botão no Dashboard permanece desabilitado.

### Composição

- `reportData.js` prepara os dados, o recorte, os metadados e as durações para apresentação.
- `pdf/theme.js` define A4 retrato, área útil, margens, cores e tipografia.
- `pdf/drawing.js` oferece texto com quebra de linhas e retângulos vetoriais.
- `pdf/layout.js` cria páginas internas conforme a necessidade e finaliza cabeçalhos,
  rodapés e a numeração `página / total`.
- `pdf/table.js` quebra linhas por largura, repete o cabeçalho em novas páginas e permite
  continuar células longas. Uma tabela vazia não abre página.
- `pdf/pages.js` compõe a capa e a página de escopo com os filtros aplicados.
  `pdf/renderReport.js` monta e serializa o documento.

### Aprovação visual

Após inspecionar o PDF de demonstração com dados sintéticos, o responsável pelo
projeto aprovou a capa institucional, a identidade visual, as margens, a tipografia,
a tabela de filtros, os metadados e a paginação. Nas próximas etapas, preserve
a composição da capa e a identidade visual aprovadas.

### Próximas seções

Na 09B, a composição interna pode receber, pela mesma paginação, o resumo executivo,
a distribuição por laboratório e dia da semana, as horas de maior utilização,
a evolução semanal ou mensal, os computadores mais usados e a síntese metodológica.
Use as métricas e séries da resposta analítica para essas seções. A distribuição
por curso e a distinção agregada dos visitantes exigem campos analíticos adicionais
que o resultado atual não oferece. Qualquer ampliação deve ocorrer no motor, com
dados recuperados para o mesmo recorte. Nenhuma seção deve produzir taxas de ocupação
sem capacidade temporal de referência.

Para gerar a amostra exclusivamente a partir das fixtures da suíte:

```sh
SGMLAB_WRITE_PDF_DEMO=1 npm test -- tests/reports/institutionalReport.test.js
```

A suíte grava `artifacts/SGMLab-09A-demonstracao.pdf` com a identificação de dados
sintéticos.
