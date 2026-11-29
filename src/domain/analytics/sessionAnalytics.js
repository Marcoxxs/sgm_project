import { computerIdFor, labById, labs } from "../sessions/labs";
import { findCourse } from "../people/academicCatalog";
import {
  DAY, MINUTE, dateKey, dayStart, localDay, monthStart, usageShiftAtMinute, usageShiftIds, weekday, weekStart,
} from "./calendar";

const weekdayIds = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
const hourMilliseconds = 60 * MINUTE;

function timeBuckets(filters) {
  const weeks = new Map();
  const months = new Map();
  for (let day = weekStart(filters.firstDay); day < filters.endDay; day += 7 * DAY) {
    const week = dateKey(day);
    weeks.set(week, { week, accessCount: 0, totalMilliseconds: 0 });
  }
  const monthStart = new Date(filters.firstDay);
  monthStart.setUTCDate(1);
  while (monthStart.getTime() < filters.endDay) {
    const month = dateKey(monthStart.getTime()).slice(0, 7);
    months.set(month, { month, accessCount: 0, totalMilliseconds: 0 });
    monthStart.setUTCMonth(monthStart.getUTCMonth() + 1);
  }
  return { weeks, months };
}

function validAccess(session) {
  return session && typeof session.id === "string" && session.id
    && typeof session.personId === "string" && session.personId
    && labById(session.labId) && Number.isFinite(session.startedAt)
    && (session.status === "active" || session.status === "closed");
}

function hasDuration(session) {
  return session.status === "closed" && Number.isFinite(session.endedAt) && session.endedAt > session.startedAt;
}

function uniqueSessions(sessions) {
  const unique = new Map();
  for (const session of sessions) {
    if (!validAccess(session)) continue;
    const previous = unique.get(session.id);
    // Uma versão encerrada com timestamps válidos prevalece sobre uma versão ativa.
    if (!previous || (!hasDuration(previous) && hasDuration(session))) unique.set(session.id, session);
  }
  return unique.values();
}

function timeForDay(start, end, midnight, windows, hours) {
  let duration = 0;
  for (const [from, to] of windows) {
    const fromTime = Math.max(start, midnight + from * MINUTE);
    const toTime = Math.min(end, midnight + to * MINUTE);
    for (let cursor = fromTime; cursor < toTime;) {
      const hour = Math.floor((cursor - midnight) / hourMilliseconds);
      const next = Math.min(toTime, midnight + (hour + 1) * hourMilliseconds);
      const elapsed = next - cursor;
      hours[hour].totalMilliseconds += elapsed;
      duration += elapsed;
      cursor = next;
    }
  }
  return duration;
}

function evolutionSeries(weeks, months, { firstDay, endDay }) {
  const monthly = months.size > 1;
  const rows = [...(monthly ? months : weeks).values()].map((row) => {
    const period = monthly ? row.month : row.week;
    const start = Date.parse(monthly ? `${period}-01` : period);
    const end = monthly ? monthStart(start, 1) : start + 7 * DAY;
    return { period, accessCount: row.accessCount, totalMilliseconds: row.totalMilliseconds, partial: start < firstDay || end > endDay };
  });
  return { granularity: monthly ? "monthly" : "weekly", rows };
}

function academicGroup(groups, key) {
  if (!groups.has(key)) groups.set(key, { accessCount: 0, people: new Set(), totalMilliseconds: 0 });
  return groups.get(key);
}

function summarizeAcademicGroup({ accessCount, people, totalMilliseconds }) {
  return { accessCount, distinctPersonCount: people.size, totalMilliseconds };
}

export function calculateSessionAnalytics(sessions, filters) {
  const { weeks, months } = timeBuckets(filters);
  const accessByWeekday = weekdayIds.map((day) => ({ day, accessCount: 0 }));
  const accessByLab = new Map(labs.map(({ id }) => [id, { labId: id, accessCount: 0 }]));
  const usageByHour = Array.from({ length: 24 }, (_, hour) => ({ hour, totalMilliseconds: 0 }));
  const computers = new Map();
  const courses = new Map();
  const types = new Map();
  const shifts = new Map(usageShiftIds.map((shiftId) => [shiftId, { shiftId, accessCount: 0, totalMilliseconds: 0 }]));
  const people = new Set();
  const days = new Map();

  function getDay(day) {
    if (!days.has(day)) {
      days.set(day, {
        midnight: dayStart(day),
        week: weeks.get(dateKey(weekStart(day))),
        month: months.get(dateKey(day).slice(0, 7)),
      });
    }
    return days.get(day);
  }

  let accessCount = 0;
  let totalMilliseconds = 0;
  let durationSessionCount = 0;

  for (const session of uniqueSessions(sessions)) {
    const { personId, labId, pcNumber, startedAt, endedAt, personAcademicSnapshot } = session;
    const snapshotType = personAcademicSnapshot?.type;
    const type = snapshotType === "student" || snapshotType === "visitor" ? snapshotType : "unknown";
    if ((filters.labId && labId !== filters.labId) ||
        (filters.course && (type === "visitor" || personAcademicSnapshot?.course !== filters.course))) continue;

    const typeGroup = academicGroup(types, type);
    const courseGroup = type === "student"
      ? academicGroup(courses, findCourse(personAcademicSnapshot?.course)?.id ?? "unknown") : null;

    if (startedAt >= filters.start && startedAt < filters.end) {
      const day = localDay(startedAt);
      const { midnight, week, month } = getDay(day);
      const minute = (startedAt - midnight) / MINUTE;
      if (filters.windows.some(([from, to]) => minute >= from && minute < to)) {
        accessCount += 1;
        people.add(personId);
        shifts.get(usageShiftAtMinute(minute)).accessCount += 1;
        typeGroup.accessCount += 1;
        typeGroup.people.add(personId);
        if (courseGroup) {
          courseGroup.accessCount += 1;
          courseGroup.people.add(personId);
        }
        accessByWeekday[weekday(day)].accessCount += 1;
        accessByLab.get(labId).accessCount += 1;
        week.accessCount += 1;
        month.accessCount += 1;
      }
    }

    if (!hasDuration(session)) continue;
    const start = Math.max(startedAt, filters.start);
    const end = Math.min(endedAt, filters.end);
    if (start >= end || filters.windows.length === 0) continue;

    let sessionDuration = 0;
    for (let day = localDay(start); day < filters.endDay; day += DAY) {
      const { midnight, week, month } = getDay(day);
      if (midnight >= end) break;
      const duration = timeForDay(start, end, midnight, filters.windows, usageByHour);
      sessionDuration += duration;
      week.totalMilliseconds += duration;
      month.totalMilliseconds += duration;
    }
    if (!sessionDuration) continue;

    totalMilliseconds += sessionDuration;
    typeGroup.totalMilliseconds += sessionDuration;
    if (courseGroup) courseGroup.totalMilliseconds += sessionDuration;
    durationSessionCount += 1;
    const lab = labById(labId);
    if (Number.isInteger(pcNumber) && pcNumber >= 1 && pcNumber <= lab.rows * lab.columns) {
      const computerId = computerIdFor(labId, pcNumber);
      const computer = computers.get(computerId) ?? { computerId, labId, pcNumber, totalMilliseconds: 0 };
      computer.totalMilliseconds += sessionDuration;
      computers.set(computerId, computer);
    }
  }

  // Os limites convencionais coincidem com as bordas das faixas horárias.
  for (const { hour, totalMilliseconds: elapsed } of usageByHour) {
    shifts.get(usageShiftAtMinute(hour * 60)).totalMilliseconds += elapsed;
  }
  const computerRanking = [...computers.values()].sort((a, b) =>
    b.totalMilliseconds - a.totalMilliseconds || a.labId.localeCompare(b.labId) || a.pcNumber - b.pcNumber,
  );
  const leadingDuration = computerRanking[0]?.totalMilliseconds;
  const accessByCourse = [...courses].map(([courseId, group]) => ({ courseId, ...summarizeAcademicGroup(group) }))
    .filter(({ accessCount: count, totalMilliseconds: elapsed }) => count > 0 || elapsed > 0)
    .sort((a, b) => b.accessCount - a.accessCount || a.courseId.localeCompare(b.courseId, "en"));

  return {
    accessCount,
    distinctPersonCount: people.size,
    totalMilliseconds,
    durationSessionCount,
    averageMilliseconds: durationSessionCount ? totalMilliseconds / durationSessionCount : 0,
    accessByWeekday,
    accessByLab: [...accessByLab.values()].map((lab) => ({
      ...lab, percentage: accessCount ? lab.accessCount / accessCount * 100 : 0,
    })),
    usageByHour,
    usageByShift: [...shifts.values()],
    accessByCourse,
    usageByPersonType: ["student", "visitor", "unknown"].map((type) => ({
      type, ...summarizeAcademicGroup(academicGroup(types, type)),
    })),
    topComputers: computerRanking.slice(0, 5),
    leadingComputers: computerRanking.filter((pc) => pc.totalMilliseconds === leadingDuration),
    evolution: evolutionSeries(weeks, months, filters),
    weekly: [...weeks.values()],
    monthly: [...months.values()],
  };
}
