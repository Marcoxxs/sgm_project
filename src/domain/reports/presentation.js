import { analyticsCalendar } from "../analytics/calendar";
import { formatAnalyticsDuration } from "../analytics/formatDuration";
import { courseLabel } from "../people/academicCatalog";
import { formatComputer, labName } from "../sessions/labs";

export const reportNumber = new Intl.NumberFormat("pt-BR");
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export const weekdays = {
  seg: "Segunda-feira", ter: "Terça-feira", qua: "Quarta-feira", qui: "Quinta-feira",
  sex: "Sexta-feira", sab: "Sábado", dom: "Domingo",
};

export const personTypes = { student: "Alunos", visitor: "Visitantes", unknown: "Tipo não identificado" };

export function percentage(value) {
  return percent.format(value / 100);
}

export function reportCourse(courseId) {
  return courseLabel(courseId) || "Curso não identificado";
}

export function reportComputer({ labId, pcNumber }) {
  return `${formatComputer(pcNumber)} (${labName(labId)})`;
}

export function hourLabel(hour) {
  const format = (value) => `${String(value).padStart(2, "0")}h`;
  return `${format(hour)}–${format(hour + 1)}`;
}

export function shiftLabel(shiftId) {
  const shift = analyticsCalendar.usageShifts[shiftId];
  return shift ? `${shift.label} (${shift.start}–${shift.end})` : `Fora dos turnos (00:00–${analyticsCalendar.usageShifts.manha.start})`;
}

const shortList = new Intl.ListFormat("pt-BR");
const number = (value) => reportNumber.format(value);

function leaderSentence(rows, metric, subject, label, format, unit) {
  const highest = rows.reduce((maximum, row) => Math.max(maximum, row[metric]), 0);
  if (!highest) return null;

  const leaders = rows.filter((row) => row[metric] === highest);
  const value = `${format(highest)}${unit ? ` ${unit(highest)}` : ""}`;
  if (leaders.length > 5) return `${subject} · ${number(leaders.length)} itens empatados, com ${value} cada.`;
  const labels = shortList.format(leaders.map(label));
  return `${subject} · ${labels} (${value}${leaders.length > 1 ? " cada, em empate" : ""}).`;
}

export function reportHighlights(analytics) {
  const accesses = (value) => value === 1 ? "acesso" : "acessos";
  return [
    leaderSentence(analytics.accessByLab, "accessCount", "Maior número por laboratório", ({ labId }) => labName(labId), number, accesses),
    leaderSentence(analytics.accessByWeekday, "accessCount", "Maior número por dia da semana", ({ day }) => weekdays[day], number, accesses),
    leaderSentence(analytics.usageByHour, "totalMilliseconds", "Maior tempo por faixa horária", ({ hour }) => hourLabel(hour), formatAnalyticsDuration),
    leaderSentence(analytics.leadingComputers, "totalMilliseconds", "Maior tempo por computador", reportComputer, formatAnalyticsDuration),
    leaderSentence(analytics.accessByCourse.filter(({ courseId }) => courseId !== "unknown"),
      "accessCount", "Maior número por curso identificado", ({ courseId }) => reportCourse(courseId), number, accesses),
  ].filter(Boolean);
}
