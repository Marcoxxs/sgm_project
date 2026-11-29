import { labById } from "../sessions/labs";

export const DAY = 86_400_000;
export const MINUTE = 60_000;
export const ANALYTICS_TIME_ZONE = "America/Fortaleza";

// Configuração institucional da análise. Ambos os limites aguardam definição.
export const analyticsCalendar = Object.freeze({
  semesters: Object.freeze([]),
  usageShifts: Object.freeze({}),
});

const localDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: ANALYTICS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
const localOffset = new Intl.DateTimeFormat("en", {
  timeZone: ANALYTICS_TIME_ZONE, timeZoneName: "longOffset",
});

export function dateKey(day) {
  return new Date(day).toISOString().slice(0, 10);
}

function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RangeError("Informe uma data no formato AAAA-MM-DD.");
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || dateKey(time) !== value) throw new RangeError("Informe uma data válida.");
  return time;
}

export function localDay(time) {
  return Date.parse(localDate.format(time));
}

export function dayStart(day) {
  const { value } = localOffset.formatToParts(day + DAY / 2).find(({ type }) => type === "timeZoneName");
  return Date.parse(`${dateKey(day)}T00:00:00${value.slice(3) || "Z"}`);
}

export function weekday(day) {
  return (new Date(day).getUTCDay() + 6) % 7;
}

export function weekStart(day) {
  return day - weekday(day) * DAY;
}

function monthStart(day, offset = 0) {
  const date = new Date(day);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.getTime();
}

function dateRange({ startDate, endDate }) {
  const start = parseDate(startDate);
  const end = parseDate(endDate) + DAY;
  if (end <= start) throw new RangeError("A data final deve ser igual ou posterior à data inicial.");
  return [start, end];
}

function semesterBounds(day, semesters) {
  const matches = (semesters ?? []).map(dateRange).filter(([start, end]) => day >= start && day < end);
  if (matches.length !== 1) {
    throw new RangeError("Configure um único semestre institucional que inclua a data selecionada.");
  }
  return matches[0];
}

function periodBounds(period, calendar) {
  if (period?.kind === "custom") return dateRange(period);

  const day = parseDate(period?.date);
  switch (period.kind) {
    case "week": return [weekStart(day), weekStart(day) + 7 * DAY];
    case "month": return [monthStart(day), monthStart(day, 1)];
    case "semester": return semesterBounds(day, calendar.semesters);
    default: throw new RangeError("Selecione um tipo de período válido.");
  }
}

function clockMinutes(time) {
  if (time === "24:00") return 1440;
  if (typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new RangeError("Informe os horários no formato HH:mm.");
  }
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function dailyRanges(range) {
  if (range == null) return [[0, 1440]];
  const start = clockMinutes(range.start);
  const end = clockMinutes(range.end);
  if (start === 1440 || start === end) throw new RangeError("Informe uma faixa de horários válida.");
  if (start < end) return [[start, end]];
  return end === 0 ? [[start, 1440]] : [[0, end], [start, 1440]];
}

export function prepareAnalyticsFilters({ period, course, labId, usageShift, timeRange } = {}, calendar = analyticsCalendar) {
  const [firstDay, endDay] = periodBounds(period, calendar);
  if (labId && !labById(labId)) throw new RangeError("Selecione um laboratório válido.");
  const shift = usageShift && Object.hasOwn(calendar.usageShifts ?? {}, usageShift)
    ? calendar.usageShifts[usageShift] : null;
  if (usageShift && !shift) {
    throw new RangeError("Configure os horários institucionais do turno de utilização selecionado.");
  }

  const times = dailyRanges(timeRange);
  const shifts = dailyRanges(shift);
  const windows = [];
  for (const [start, end] of times) {
    for (const [shiftStart, shiftEnd] of shifts) {
      const from = Math.max(start, shiftStart);
      const to = Math.min(end, shiftEnd);
      if (from < to) windows.push([from, to]);
    }
  }

  return {
    firstDay, endDay, start: dayStart(firstDay), end: dayStart(endDay),
    course, labId, windows,
  };
}
