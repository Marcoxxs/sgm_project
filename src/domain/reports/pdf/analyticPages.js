import { formatAnalyticsDuration } from "../../analytics/formatDuration";
import { formatComputer, labName } from "../../sessions/labs";
import { hourLabel, personTypes, reportCourse, reportHighlights, reportNumber, shiftLabel, weekdays } from "../presentation";
import { drawHorizontalBars, drawLabDonut, drawVerticalBars } from "./charts";
import { drawTable } from "./table";
import { palette } from "./theme";

const number = (value) => reportNumber.format(value);
const duration = formatAnalyticsDuration;
const note = { size: 10, lineHeight: 14, color: palette.muted };

function subheading(flow, fonts, title) {
  flow.text(title, { font: fonts.bold, size: 12, after: 4, keepWithNext: 56 });
}

export function composeDistribution(flow, fonts, { analytics }) {
  flow.heading("Distribuição de utilização");

  if (!analytics.accessCount) {
    flow.text("Nenhum acesso iniciado no recorte para distribuir por dia ou laboratório.");
    return;
  }
  const weekdayRows = analytics.accessByWeekday.map(({ day, accessCount }) => ({
    label: weekdays[day].split("-")[0], value: accessCount,
  }));
  drawVerticalBars(flow, fonts, { title: "Acessos por dia da semana", rows: weekdayRows,
    maximum: Math.max(...weekdayRows.map(({ value }) => value)) });
  drawLabDonut(flow, fonts, analytics.accessByLab.map((row) => ({ ...row, label: labName(row.labId) })), analytics.accessCount);
}

function periodLabel(period, monthly) {
  const [year, month, day] = period.split("-");
  return monthly ? `${month}/${year}` : `${day}/${month}/${year}`;
}

function composeEvolution(flow, fonts, { rows, granularity }) {
  const monthly = granularity === "monthly";
  const title = monthly ? "Evolução mensal" : "Evolução semanal";
  const maximum = Math.max(1, ...rows.map(({ accessCount }) => accessCount));
  const chartRows = rows.map(({ period, accessCount, partial }) => ({
    label: `${periodLabel(period, monthly)}${partial ? "*" : ""}`, value: accessCount,
  }));
  for (let offset = 0; offset < chartRows.length; offset += 8) {
    const chunk = chartRows.slice(offset, offset + 8);
    drawVerticalBars(flow, fonts, { title: `${title}${offset > 0 ? " (continuação)" : ""} · acessos`, rows: chunk, maximum, compact: true });
  }
  if (rows.some(({ partial }) => partial)) flow.text("* Período parcialmente abrangido pelo recorte.", note);
  drawTable(flow, fonts, [{ label: monthly ? "Mês" : "Semana iniciada em", weight: 2 },
    { label: "Acessos" }, { label: "Tempo no recorte", weight: 2 }],
  rows.map(({ period, accessCount, totalMilliseconds, partial }) => [
    `${periodLabel(period, monthly)}${partial ? " (parcial)" : ""}`, number(accessCount), duration(totalMilliseconds),
  ]));
}

export function composeTemporal(flow, fonts, { analytics }) {
  flow.heading("Análise temporal");
  composeEvolution(flow, fonts, analytics.evolution);

  const busiest = analytics.usageByHour.filter(({ totalMilliseconds }) => totalMilliseconds > 0)
    .sort((a, b) => b.totalMilliseconds - a.totalMilliseconds || a.hour - b.hour).slice(0, 5);
  if (busiest.length) {
    drawHorizontalBars(flow, fonts, { title: "Horários de maior utilização", rows: busiest.map(({ hour, totalMilliseconds }) => ({
      label: hourLabel(hour), value: totalMilliseconds, formatted: duration(totalMilliseconds),
    })) });
  } else {
    flow.text("Horários de maior utilização indisponíveis para um recorte sem tempo consolidado.", note);
  }

  subheading(flow, fonts, "Distribuição por turno de utilização");
  const shifts = analytics.usageByShift.filter(({ shiftId, accessCount, totalMilliseconds }) =>
    shiftId !== "outside" || accessCount > 0 || totalMilliseconds > 0);
  drawTable(flow, fonts, [{ label: "Faixa local", weight: 2 }, { label: "Acessos" }, { label: "Tempo no recorte" }],
    shifts.map(({ shiftId, accessCount, totalMilliseconds }) => [shiftLabel(shiftId), number(accessCount), duration(totalMilliseconds)]));
}

export function composeAcademic(flow, fonts, { analytics }) {
  flow.heading("Distribuição acadêmica e computadores");
  const courses = analytics.accessByCourse;
  if (courses.length) {
    subheading(flow, fonts, "Distribuição por curso");
    drawTable(flow, fonts, [{ label: "Curso", weight: 3 }, { label: "Acessos" },
      { label: "Usuários distintos", weight: 1.3 }, { label: "Tempo no recorte", weight: 1.5 }],
    courses.map(({ courseId, accessCount, distinctPersonCount, totalMilliseconds }) => [
      reportCourse(courseId), number(accessCount), number(distinctPersonCount), duration(totalMilliseconds),
    ]));
    flow.text("Uma pessoa com acessos registrados em cursos diferentes conta uma vez em cada curso. As contagens por curso não devem ser somadas para obter o total global.", note);
  } else {
    flow.text("Nenhum registro de aluno com contribuição neste recorte para a distribuição por curso.", note);
  }

  subheading(flow, fonts, "Utilização por tipo de usuário");
  drawTable(flow, fonts, [{ label: "Tipo de usuário", weight: 2 }, { label: "Acessos" },
    { label: "Usuários distintos", weight: 1.4 }, { label: "Tempo no recorte", weight: 1.4 }],
  analytics.usageByPersonType.filter(({ type, accessCount, totalMilliseconds }) =>
    type !== "unknown" || accessCount > 0 || totalMilliseconds > 0)
    .map(({ type, accessCount, distinctPersonCount, totalMilliseconds }) => [
      personTypes[type], number(accessCount), number(distinctPersonCount), duration(totalMilliseconds),
    ]));

  if (analytics.topComputers.length) {
    subheading(flow, fonts, "Computadores com maior utilização");
    drawTable(flow, fonts, [{ label: "Posição" }, { label: "Computador" },
      { label: "Laboratório", weight: 2 }, { label: "Tempo de utilização", weight: 1.6 }],
    analytics.topComputers.map(({ pcNumber, labId, totalMilliseconds }, index) => [
      number(index + 1), formatComputer(pcNumber), labName(labId), duration(totalMilliseconds),
    ]));
  } else {
    flow.text("Nenhum computador com tempo consolidado neste recorte.", note);
  }

  const courseBars = courses.filter(({ accessCount }) => accessCount > 0);
  if (courseBars.length) {
    drawHorizontalBars(flow, fonts, { title: "Acessos por curso", onlyIfFits: true, rows: courseBars.map(({ courseId, accessCount }) => ({
      label: reportCourse(courseId), value: accessCount, formatted: number(accessCount),
    })) });
  }
}

export function composeSynthesis(flow, fonts, { analytics, status, metadata }) {
  flow.heading("Síntese dos resultados e metodologia");
  if (status !== "empty") {
    const accesses = analytics.accessCount === 1 ? "acesso iniciado" : "acessos iniciados";
    const people = analytics.distinctPersonCount === 1 ? "pessoa distinta" : "pessoas distintas";
    flow.text(`O recorte registrou ${number(analytics.accessCount)} ${accesses} e ${number(analytics.distinctPersonCount)} ${people} entre esses acessos.`);
    reportHighlights(analytics).forEach((highlight) => flow.text(highlight, { after: 4 }));
  }
  subheading(flow, fonts, "Critérios de cálculo");
  flow.text("Um acesso corresponde a uma sessão iniciada no recorte e compatível com os filtros. A contagem de usuários distintos considera cada pessoa uma vez entre esses acessos. Sessões ativas podem contar como acessos.");
  flow.text("O tempo total soma apenas trechos válidos de sessões encerradas que coincidem com as datas e horários do recorte, mesmo quando a sessão começou antes. A média divide esse total pelas sessões encerradas que contribuíram com tempo positivo.");
  flow.text("O curso e o tipo vêm do snapshot da sessão. Visitantes ficam fora da distribuição acadêmica. Alunos sem curso reconhecido aparecem como curso não identificado. Registros sem tipo reconhecido ficam em categoria própria. As contagens de pessoas por curso ou tipo podem se sobrepor.");
  const shifts = analytics.usageByShift.map(({ shiftId }) => shiftLabel(shiftId)).join(", ");
  flow.text(`Fuso de referência ${metadata.timeZone}. Os intervalos incluem o início e excluem o fim. Turnos analíticos: ${shifts}. Os semestres são janeiro a junho e julho a dezembro. Esses recortes são convenções de análise do SGMLab.`);
  flow.text("As durações são calculadas com a precisão dos timestamps e arredondadas ao segundo mais próximo para exibição. A soma de valores exibidos pode diferir ligeiramente do total.");
  flow.text("Tempo acumulado é a soma do uso dos computadores e pode incluir utilizações simultâneas. Uma taxa percentual de ocupação exigiria a capacidade temporal disponível e os horários oficiais de funcionamento.");
}
