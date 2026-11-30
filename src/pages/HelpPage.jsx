import {
  Accordion, AccordionDetails, AccordionSummary, Box, Card, Stack, Typography,
} from "@mui/material";
import BuildOutlined from "@mui/icons-material/BuildOutlined";
import ExpandMore from "@mui/icons-material/ExpandMore";
import HelpOutline from "@mui/icons-material/HelpOutline";
import MonitorOutlined from "@mui/icons-material/MonitorOutlined";
import PictureAsPdfOutlined from "@mui/icons-material/PictureAsPdfOutlined";
import PlayArrowOutlined from "@mui/icons-material/PlayArrowOutlined";
import PageHeader from "../components/PageHeader";
import { computerStatus } from "../components/labs/computerStatus";
import { labs } from "../domain/sessions/labs";
import { navigation } from "../routes/navigation";

const navigationIcons = Object.fromEntries(navigation.map(({ path, Icon }) => [path, Icon]));

function ComputerLegend() {
  return (
    <Stack component="ul" aria-label="Legenda dos estados dos computadores"
      direction="row" useFlexGap flexWrap="wrap" spacing={1}
      sx={{ listStyle: "none", m: 0, p: 0 }}>
      {[
        ["available", "Branco — computador disponível"],
        ["occupied", "Azul — computador ocupado"],
        ["maintenance", "Vermelho — computador em manutenção"],
      ].map(([status, label]) => (
        <Stack component="li" key={status} direction="row" spacing={1} alignItems="center"
          sx={{ px: 1.25, py: 0.65, border: 1, borderColor: "divider", borderRadius: 1 }}>
          <Box aria-hidden="true" sx={{
            width: 12, height: 12, flexShrink: 0, borderRadius: "50%", border: 1,
            borderColor: "text.secondary", bgcolor: computerStatus[status].color,
          }} />
          <span>{label}</span>
        </Stack>
      ))}
    </Stack>
  );
}

const topics = [
  {
    id: "primeiros-passos", title: "Primeiros passos", icon: HelpOutline,
    content: <>
      <p>O SGMLab é destinado ao gerenciamento e ao monitoramento do uso dos laboratórios de informática da UESPI, Campus Parnaíba. O acesso é reservado a monitores com conta autorizada e ativa.</p>
      <p>Use o menu lateral para abrir Home, Cadastros, Registros, Dashboard, Anotações e Ajuda. Em telas menores, use <strong>Abrir menu</strong>.</p>
      <p>Confira a pessoa e o computador antes de registrar uma sessão. Registre o início, o encerramento e as mudanças de manutenção no momento em que ocorrerem.</p>
    </>,
  },
  {
    id: "laboratorios", title: "Laboratórios e mapas virtuais", icon: MonitorOutlined,
    content: <>
      <p>Na <strong>Home</strong>, escolha a aba do laboratório e selecione o computador numerado para abrir suas ações. Os mapas reproduzem a disposição física dos computadores.</p>
      <ul>
        {labs.map(({ id, name, rows, columns }) => (
          <li key={id}><strong>{name}</strong> · {rows * columns} computadores em {rows} fileiras de {columns}.</li>
        ))}
      </ul>
      <ComputerLegend />
      <p>As cores refletem as operações registradas pelos monitores. O uso físico dos computadores requer registro manual.</p>
    </>,
  },
  {
    id: "sessoes", title: "Sessões de utilização", icon: PlayArrowOutlined,
    content: <>
      <ol>
        <li>Selecione um computador disponível na Home e escolha <strong>Iniciar sessão</strong>.</li>
        <li>Informe a matrícula do aluno ou o código do visitante no formato <strong>VIS-XXXX</strong> e selecione <strong>Consultar</strong>.</li>
        <li>Confira o nome e o identificador retornados. Se estiverem corretos, selecione <strong>Confirmar início</strong>.</li>
        <li>Ao terminar a utilização, abra o mesmo computador e selecione <strong>Encerrar sessão</strong>.</li>
      </ol>
      <p>Se a matrícula não for encontrada, use <strong>Cadastrar aluno</strong> no próprio aviso. Para um visitante sem código, cadastre-o em <strong>Cadastros</strong> e depois volte ao mapa com o código recebido.</p>
      <p>O sistema recusa o início em computadores ocupados ou em manutenção, e impede que a mesma pessoa tenha duas sessões ativas. O tempo de uso é calculado pela diferença entre a entrada e a saída registradas. O monitor registra ambas as operações, e o sistema acompanha somente os horários da sessão.</p>
    </>,
  },
  {
    id: "manutencao", title: "Manutenção", icon: BuildOutlined,
    content: <p>Abra um computador disponível e selecione <strong>Manutenção</strong>. Ele ficará vermelho e indisponível para novas sessões. Se houver sessão ativa, encerre-a quando o uso terminar antes de registrar a manutenção. Quando o equipamento voltar a estar disponível, abra o computador e selecione <strong>Retirar da manutenção</strong>.</p>,
  },
  {
    id: "cadastros", title: "Cadastros", icon: navigationIcons["/cadastros"],
    content: <>
      <p>Em <strong>Cadastros</strong>, escolha o tipo de pessoa e preencha os campos antes de selecionar <strong>Cadastrar aluno</strong> ou <strong>Cadastrar visitante</strong>.</p>
      <ul>
        <li><strong>Aluno</strong> · informe nome completo, matrícula, curso, período acadêmico e turno acadêmico. A matrícula é única, usa apenas números e preserva zeros à esquerda.</li>
        <li><strong>Visitante</strong> · informe o nome completo. Ao salvar, o sistema atribui um código VIS único e permanente. Pessoas com o mesmo nome são distinguidas pelo código.</li>
      </ul>
      <p>Se a matrícula já estiver cadastrada, procure o registro existente em <strong>Registros</strong>. Corrija os dados ali, se necessário.</p>
      <p>No cadastro iniciado pelo mapa, a matrícula consultada vem preenchida. Após salvar, você retorna ao mesmo computador com a pessoa identificada. A sessão só começa quando você seleciona <strong>Confirmar início</strong>.</p>
    </>,
  },
  {
    id: "registros", title: "Registros", icon: navigationIcons["/registros"],
    content: <>
      <p>Pesquise por nome, matrícula ou código VIS. Você pode selecionar um curso e ordenar por <strong>Acessos</strong> em ordem alfabética, mais recentes ou mais antigos. Selecione <strong>Filtrar</strong> para aplicar a busca e <strong>Limpar filtros</strong> para voltar à lista inicial.</p>
      <p>Selecione o nome para abrir os detalhes e consultar o histórico. <strong>Entrada</strong> é o horário de início. <strong>Saída</strong> é o horário de encerramento. <strong>Duração</strong> é o tempo entre eles. Uma sessão aberta aparece como <strong>Em andamento</strong>. Use <strong>Carregar mais sessões</strong> quando a opção estiver disponível.</p>
      <p>Para corrigir o cadastro, selecione <strong>Editar dados</strong> e depois <strong>Concluir</strong>. A correção preserva o histórico e o código VIS.</p>
    </>,
  },
  {
    id: "dashboard", title: "Dashboard", icon: navigationIcons["/dashboard"],
    content: <>
      <p>Escolha um período semanal, mensal, semestral ou personalizado. Se necessário, ajuste curso, laboratório, turno de utilização e intervalo de horários. Selecione <strong>Filtrar</strong> para aplicar o recorte. <strong>Limpar filtros</strong> restaura o mês atual e as opções padrão.</p>
      <ul>
        <li><strong>Total de acessos</strong> conta as sessões iniciadas no recorte aplicado, inclusive as que ainda estão ativas.</li>
        <li><strong>Usuários distintos</strong> conta cada pessoa uma vez entre esses acessos.</li>
        <li><strong>Tempo total de utilização</strong> soma somente os trechos válidos de sessões encerradas que coincidem com o recorte, mesmo quando a sessão começou antes dele.</li>
        <li><strong>Duração média</strong> divide esse tempo pelo número de sessões encerradas que contribuíram com tempo positivo.</li>
      </ul>
      <p>Os gráficos mostram acessos pelo dia da semana de início e por laboratório. Os horários e os computadores com maior utilização são ordenados pelo tempo acumulado. O percentual por laboratório indica sua participação nos acessos. Uma taxa de ocupação exigiria conhecer o tempo disponível dos computadores.</p>
      <p>O curso segue o registro acadêmico da sessão. O turno de utilização segue o horário de Fortaleza, independentemente do turno acadêmico do aluno.</p>
    </>,
  },
  {
    id: "relatorios", title: "Relatórios institucionais", icon: PictureAsPdfOutlined,
    content: <>
      <p>No <strong>Dashboard</strong>, selecione o período e os filtros e clique em <strong>Filtrar</strong>. Após a consulta, selecione <strong>Gerar Relatório (PDF)</strong>. Procure o arquivo no histórico de downloads do navegador ou na pasta em que ele salva arquivos.</p>
      <p>O PDF usa os filtros efetivamente aplicados. Inclui capa, filtros e indicadores, distribuições por dia e laboratório, evolução semanal ou mensal, horários e turnos de utilização, distribuição acadêmica, ranking e metodologia. Um recorte sem acessos nem tempo de utilização gera um documento com capa, escopo e metodologia.</p>
      <p>As durações do Dashboard e do PDF são arredondadas separadamente para exibição. Por isso, a soma das durações exibidas pode diferir ligeiramente do total.</p>
    </>,
  },
  {
    id: "anotacoes", title: "Anotações", icon: navigationIcons["/anotacoes"],
    content: <>
      <p>Selecione <strong>Nova anotação</strong>, informe título e conteúdo, escolha uma cor se desejar e selecione <strong>Salvar anotação</strong>. O título aceita até 100 caracteres e o conteúdo até 2.000.</p>
      <p>Monitores ativos consultam o mesmo mural. Autor e horário de criação são registrados automaticamente. Apenas o autor pode usar os ícones de lápis e lixeira no próprio card. Use o lápis para alterar os campos e salvar. A edição preserva a data original e mostra <strong>Editada</strong>. Use a lixeira e confirme em <strong>Excluir</strong> para remover a anotação.</p>
      <p>Compartilhe apenas informações úteis à rotina dos laboratórios. Evite inserir senhas, credenciais ou dados pessoais desnecessários nos recados.</p>
    </>,
  },
];

const questions = [
  ["cores", "O que significam as cores dos computadores?", "Branco indica disponível, azul indica ocupado e vermelho indica manutenção."],
  ["aluno", "O que fazer quando um aluno não está cadastrado?", "Selecione Cadastrar aluno no aviso da consulta. Depois de salvar, confirme a identificação e o início no computador original."],
  ["ocupado", "Posso iniciar uma sessão em um computador ocupado?", "O início exige um computador disponível. Escolha outro computador ou encerre a sessão atual quando o uso terminar."],
  ["manutencao", "Posso colocar um computador ocupado em manutenção?", "A manutenção fica disponível depois que o monitor encerrar a sessão ativa."],
  ["historico", "Como consultar os acessos anteriores de um aluno?", "Em Registros, filtre pela matrícula e selecione o nome para abrir o histórico."],
  ["corrigir", "Como corrigir informações cadastrais?", "Abra os detalhes em Registros, selecione Editar dados e confirme em Concluir."],
  ["filtro", "Por que o Dashboard não mudou depois de alterar um filtro?", "As alterações só entram em vigor ao selecionar Filtrar. Até lá, os indicadores exibem o último recorte aplicado."],
  ["pdf-vazio", "Posso gerar um relatório sem registros?", "Sim. Aguarde o resultado da consulta e use Gerar Relatório (PDF). O documento indicará que o recorte está vazio."],
  ["duracoes", "Por que algumas durações apresentam diferenças de um segundo?", "O arredondamento ao segundo mais próximo é feito separadamente para cada valor exibido. A soma das partes pode diferir do total."],
  ["autor", "Posso editar uma anotação criada por outro monitor?", "A edição e a exclusão são exclusivas do autor. Os demais monitores ativos podem ler o recado."],
  ["erro", "O que fazer se uma operação apresentar erro?", "Leia o aviso, confira os dados, o estado do computador e a conexão, conforme a operação. Confira o estado exibido antes de repetir. Se o problema persistir, procure o responsável pelo sistema ou a administração dos laboratórios."],
];

function HelpAccordion({ id, title, icon: Icon, children }) {
  return (
    <Accordion variant="outlined" disableGutters
      sx={{ borderRadius: 2, "&::before": { display: "none" } }}>
      <AccordionSummary id={`${id}-titulo`} aria-controls={`${id}-conteudo`} expandIcon={<ExpandMore />}
        sx={{ gap: 1, "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -3 } }}>
        <Stack component="span" direction="row" spacing={1.25} alignItems="center" sx={{ minWidth: 0 }}>
          {Icon && <Icon fontSize="small" sx={{ color: "primary.main", flexShrink: 0 }} />}
          <Typography component="span" sx={{ fontWeight: 650, overflowWrap: "anywhere" }}>{title}</Typography>
        </Stack>
      </AccordionSummary>
      <AccordionDetails sx={{
        typography: "body2", color: "text.secondary", overflowWrap: "anywhere",
        borderTop: 1, borderColor: "divider", pt: 1.5,
        "& p, & ol, & ul:not([aria-label])": { mt: 0, mb: 1.25 },
        "& ol, & ul:not([aria-label])": { pl: { xs: 2.5, sm: 3 } },
        "& ol > li + li, & ul:not([aria-label]) > li + li": { mt: 0.5 },
        "& > :last-child": { mb: 0 },
      }}>
        {children}
      </AccordionDetails>
    </Accordion>
  );
}

export default function HelpPage() {
  return (
    <Stack spacing={{ xs: 2.5, sm: 3 }}>
      <PageHeader title="Ajuda" description="Encontre orientações e respostas para utilizar as funcionalidades do SGMLab." />
      <Stack component="section" aria-labelledby="manual-ajuda" spacing={1}>
        <Typography component="h2" variant="h2" id="manual-ajuda">Manual de utilização</Typography>
        {topics.map(({ id, title, icon, content }) => (
          <HelpAccordion key={id} id={`manual-${id}`} title={title} icon={icon}>{content}</HelpAccordion>
        ))}
      </Stack>
      <Stack component="section" aria-labelledby="faq-ajuda" spacing={1}>
        <Typography component="h2" variant="h2" id="faq-ajuda">Perguntas frequentes</Typography>
        {questions.map(([id, question, answer]) => (
          <HelpAccordion key={id} id={`faq-${id}`} title={question}><p>{answer}</p></HelpAccordion>
        ))}
      </Stack>
      <Card component="section" aria-labelledby="sobre-ajuda" sx={{ p: { xs: 2, sm: 2.5 } }}>
        <Stack spacing={0.75}>
          <Typography component="h2" variant="h2" id="sobre-ajuda">Sobre o SGMLab</Typography>
          <Typography variant="body2"><strong>SGMLab</strong> · Sistema de Gerenciamento e Monitoramento dos Laboratórios</Typography>
          <Typography variant="body2" color="text.secondary">Universidade Estadual do Piauí · Campus Parnaíba</Typography>
          <Typography variant="body2" color="text.secondary">Desenvolvido como Trabalho de Conclusão de Curso, com finalidade acadêmica e operacional de acompanhar a utilização dos laboratórios de informática.</Typography>
        </Stack>
      </Card>
    </Stack>
  );
}
