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
O repositório Firestore fica fora do fluxo. O renderizador é importado sob demanda.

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

## Etapa 09B

A capa, a tipografia, as margens e a identidade visual aprovadas na 09A são usadas
no relatório analítico. O escopo inclui quatro indicadores e a tabela de filtros.
As páginas seguintes apresentam distribuição de acessos, análise temporal, dados
acadêmicos, computadores e síntese factual. A rosca e os gráficos de barras são
vetoriais. O ranking inclui até cinco computadores, com desempate por laboratório
e número do PC. A síntese reconhece empates, inclusive quando mais de cinco
computadores dividem o maior tempo. Nas tabelas longas, as páginas seguintes
repetem o cabeçalho. O recorte vazio contém capa, escopo e metodologia.

O PDF usa o resultado completo da consulta já concluída. Os novos agregados
também são produzidos pelo motor para o Dashboard com os mesmos filtros e as
mesmas sessões. O [modelo dos agregados](firestore-structure.md#agregados-para-o-pdf)
detalha os denominadores, o tratamento de visitantes e as fronteiras temporais.
A evolução exibe semanas em recortes de um único mês e meses quando o recorte
cruza meses, com indicação explícita de cobertura parcial. O gráfico de cursos é
incluído quando cabe na página. A tabela inclui todos os cursos com contribuição,
mesmo com poucos acessos. A rosca já fornece valores e percentuais por laboratório
na legenda.

Para gerar as três amostras, marcadas como sintéticas na capa, nos rodapés e nos
metadados, use:

```sh
SGMLAB_WRITE_PDF_DEMO=1 npm test -- tests/reports/analyticReport.test.js
```

- `artifacts/SGMLab-09B-demonstracao-completa.pdf`
- `artifacts/SGMLab-09B-demonstracao-multimensal.pdf`
- `artifacts/SGMLab-09B-demonstracao-sem-registros.pdf`

### Aprovação visual e conferência matemática da 09B

O responsável pelo projeto inspecionou as 15 páginas das três demonstrações
sintéticas. O relatório completo e o multimensal tinham seis páginas cada,
e o relatório sem registros tinha três páginas.

A inspeção aprovou a identidade visual, a composição, os gráficos, as tabelas,
a paginação, a síntese automática e a metodologia. A conferência matemática
das amostras confirmou a consistência entre os indicadores e as distribuições
apresentadas.

## Etapa 09C — Geração pelo Dashboard

O botão **Gerar Relatório (PDF)** usa o par de filtros aplicados e resultado da
consulta concluída em exibição. Ele fica disponível nos estados `ready` e
`empty`, inclusive em um recorte sem registros. A preparação copia os agregados
e os metadados do recorte no clique e registra o instante de emissão pelo relógio
do navegador. Alterações posteriores, inclusive a aplicação de outro recorte,
não afetam o PDF que está sendo gerado. O Dashboard continua usando sua consulta
analítica existente.

Durante a geração, o botão exibe **Gerando relatório...** com um indicador de
processamento e bloqueia novos acionamentos. Um Blob PDF e uma URL temporária
permitem ao navegador iniciar o download em um link descartável. O link é
removido e a URL é revogada após o acionamento. O arquivo segue o padrão
`SGMLab-Relatorio-AAAA-MM-DD_a_AAAA-MM-DD.pdf`. O relatório gerado pelo Dashboard
usa os metadados de produção e a emissão é exibida em `America/Fortaleza`.

O aviso de sucesso indica que o download foi solicitado ao navegador. Erros
detectáveis na geração ou no acionamento geram avisos distintos e permitem
nova tentativa. A confirmação de que o arquivo foi salvo e aberto depende
do navegador.

### Testes automatizados

Na validação da 09C, `npm test` aprovou 133 testes e `npm run test:rules` aprovou
66 no emulador. Os testes do Dashboard usam respostas de consulta sintéticas e
verificam o PDF gerado, o recorte capturado, os estados do botão, o acionamento
do link e a liberação da URL. Também cobrem a tentativa de acionamento duplicado
e a recuperação após falhas de geração ou download.

### Validação funcional e aprovação

O responsável pelo projeto gerou diretamente pelo Dashboard e inspecionou três
relatórios, totalizando 15 páginas. Os documentos foram gerados com registros de
teste persistidos no Firebase real. Esses registros não representam dados oficiais
de utilização institucional.

| Relatório | Páginas | Acessos | Usuários distintos | Tempo total | Duração média |
| --- | ---: | ---: | ---: | ---: | ---: |
| Geral | 6 | 4 | 2 | 5 min 40 s | 1 min 25 s |
| Filtrado pelo curso TSC | 6 | 3 | 1 | 4 min 22 s | 1 min 27 s |
| Carnaúba Lab sem registros | 3 | 0 | 0 | 0 s | 0 s |

No relatório geral, o Delta Lab concentrou 100% dos acessos. No recorte do TSC,
as distribuições acadêmicas e temporais e o ranking de computadores respeitaram
o filtro. O relatório de Carnaúba Lab informou a ausência de registros e apresentou
capa, escopo e metodologia, sem gráficos e tabelas analíticas.

A conferência manual confirmou o download no navegador, o padrão do nome dos
arquivos, a data e a hora de emissão no fuso de Fortaleza, a ausência da identificação
de demonstração, a consistência matemática dos indicadores e a preservação da
identidade visual aprovada.
