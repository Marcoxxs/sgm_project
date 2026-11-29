import { labById } from "../sessions/labs";

export const DAY = 86_400_000;
export const MINUTE = 60_000;
export const ANALYTICS_TIME_ZONE = "America/Fortaleza";

// Convenções analíticas do SGMLab.
export const analyticsCalendar = Object.freeze({
  semesterStartMonths: Object.freeze([1, 7]),
  usageShifts: Object.freeze({
    manha: Object.freeze({ label: "Manhã", start: "06:00", end: "12:00" }),
    tarde: Object.freeze({ label: "Tarde", start: "12:00", end: "18:00" }),
    noite: Object.freeze({ label: "Noite", start: "18:00", end: "00:00" }),
  }),
});

export function semesterDate(year, semester) {
  const month = analyticsCalendar.semesterStartMonths[semester - 1];
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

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

export function monthStart(day, offset = 0) {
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

function semesterBounds(day, calendar) {
  const year = dateKey(day).slice(0, 4);
  const starts = analyticsCalendar.semesterStartMonths.map((_, index) => parseDate(semesterDate(year, index + 1)));
  const civilBounds = [[starts[0], starts[1]], [starts[1], monthStart(starts[0], 12)]];
  const bounds = calendar.semesters?.map(dateRange) ?? civilBounds;
  const matches = bounds.filter(([start, end]) => day >= start && day < end);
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
    case "semester": return semesterBounds(day, calendar);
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
    throw new RangeError("Selecione um turno de utilização válido.");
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


export const usageShiftIds = Object.freeze([...Object.keys(analyticsCalendar.usageShifts), "outside"]);

const shiftRanges = Object.entries(analyticsCalendar.usageShifts).map(([id, range]) => [id, dailyRanges(range)]);

export function usageShiftAtMinute(minute) {
  return shiftRanges.find(([, ranges]) => ranges.some(([from, to]) => minute >= from && minute < to))?.[0] ?? "outside";
}
