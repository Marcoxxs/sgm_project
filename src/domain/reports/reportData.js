import { ANALYTICS_TIME_ZONE, analyticsCalendar, dateKey, localDay, prepareAnalyticsFilters, usageShiftIds } from "../analytics/calendar";
import { formatAnalyticsDuration } from "../analytics/formatDuration";
import { courseLabel } from "../people/academicCatalog";
import { formatDate, formatDateTime } from "../people/personUsage";
import { labName, labs } from "../sessions/labs";

const metrics = ["accessCount", "distinctPersonCount", "totalMilliseconds", "durationSessionCount", "averageMilliseconds"];
const seriesFields = {
  accessByWeekday: ["day", "accessCount"],
  accessByLab: ["labId", "accessCount", "percentage"],
  usageByHour: ["hour", "totalMilliseconds"],
  topComputers: ["computerId", "labId", "pcNumber", "totalMilliseconds"],
  leadingComputers: ["computerId", "labId", "pcNumber", "totalMilliseconds"],
  usageByShift: ["shiftId", "accessCount", "totalMilliseconds"],
  accessByCourse: ["courseId", "accessCount", "distinctPersonCount", "totalMilliseconds"],
  usageByPersonType: ["type", "accessCount", "distinctPersonCount", "totalMilliseconds"],
  weekly: ["week", "accessCount", "totalMilliseconds"],
  monthly: ["month", "accessCount", "totalMilliseconds"],
};
const fixedSeriesLengths = { accessByWeekday: 7, accessByLab: labs.length, usageByHour: 24, usageByShift: usageShiftIds.length, usageByPersonType: 3 };
const textFields = new Set(["day", "labId", "computerId", "week", "month", "shiftId", "courseId", "type", "period"]);
const periodLabels = { week: "Semanal", month: "Mensal", semester: "Semestral", custom: "Personalizado" };

function selectMetrics(source, fields) {
  return Object.fromEntries(fields.map((field) => {
    const value = source?.[field];
    const valid = textFields.has(field)
      ? typeof value === "string" && value.length > 0
      : Number.isFinite(value) && value >= 0;
    if (!valid) throw new TypeError(`Resultado analítico inválido no campo ${field}.`);
    return [field, value];
  }));
}

function reportAnalytics(source) {
  const selected = selectMetrics(source, metrics);
  for (const [series, fields] of Object.entries(seriesFields)) {
    if (!Array.isArray(source[series])) throw new TypeError(`Resultado analítico sem a série ${series}.`);
    const length = fixedSeriesLengths[series];
    if (length !== undefined && source[series].length !== length) {
      throw new TypeError(`Resultado analítico com a série ${series} incompleta.`);
    }
    selected[series] = source[series].map((row) => selectMetrics(row, fields));
  }
  const { granularity, rows } = source.evolution ?? {};
  if (!["weekly", "monthly"].includes(granularity) || !Array.isArray(rows) || rows.length === 0) {
    throw new TypeError("Resultado analítico sem a evolução temporal.");
  }
  selected.evolution = {
    granularity,
    rows: rows.map((row) => {
      if (typeof row?.partial !== "boolean") throw new TypeError("Cobertura temporal inválida.");
      return { ...selectMetrics(row, ["period", "accessCount", "totalMilliseconds"]), partial: row.partial };
    }),
  };
  return selected;
}

export function prepareInstitutionalReport({ applied, issuedAt, synthetic = false }) {
  const { filters, result } = applied ?? {};
  if (result?.status !== "ready" && result?.status !== "empty") {
    throw new TypeError("O relatório exige uma consulta analítica concluída e completa.");
  }
  if (!filters) throw new TypeError("Informe os filtros aplicados à consulta.");
  if (!Number.isFinite(issuedAt) || !Number.isFinite(new Date(issuedAt).getTime())) {
    throw new RangeError("Informe um instante de emissão válido.");
  }
  if (typeof synthetic !== "boolean") throw new TypeError("Informe se a origem dos dados é sintética.");

  const { start, end } = prepareAnalyticsFilters(filters);
  const { period, course, labId, usageShift, timeRange } = filters;
  const selectedCourse = course ? courseLabel(course) : "Todos os cursos";
  if (!selectedCourse) throw new RangeError("O curso aplicado não está no catálogo do SGMLab.");

  const shift = usageShift ? analyticsCalendar.usageShifts[usageShift] : null;
  const firstDate = formatDate(start);
  const lastDate = formatDate(end - 1);
  const startKey = dateKey(localDay(start));
  const endKey = dateKey(localDay(end - 1));
  const analytics = reportAnalytics(result.analytics);

  return {
    metadata: {
      title: "Relatório de utilização dos laboratórios",
      institution: "Universidade Estadual do Piauí",
      campus: "Campus Parnaíba",
      system: "SGMLab",
      systemName: "Sistema de Gerenciamento e Monitoramento dos Laboratórios",
      period: `${firstDate} a ${lastDate}`,
      issuedAt,
      issueLabel: formatDateTime(issuedAt),
      timeZone: ANALYTICS_TIME_ZONE,
      synthetic,
      filename: synthetic
        ? `SGMLab-demonstracao-${startKey}-a-${endKey}.pdf`
        : `SGMLab-Relatorio-${startKey}_a_${endKey}.pdf`,
      filters: {
        period: periodLabels[period.kind],
        course: selectedCourse,
        lab: labId ? labName(labId) : "Todos os laboratórios",
        shift: shift ? `${shift.label} (${shift.start}–${shift.end})` : "Todos os turnos",
        hours: timeRange ? `${timeRange.start}–${timeRange.end}` : "Dia inteiro",
      },
    },
    status: result.status,
    analytics,
    formattedDurations: {
      total: formatAnalyticsDuration(analytics.totalMilliseconds),
      average: formatAnalyticsDuration(analytics.averageMilliseconds),
    },
  };
}
