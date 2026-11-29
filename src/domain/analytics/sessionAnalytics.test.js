import { describe, expect, it } from "vitest";
import { DAY, prepareAnalyticsFilters } from "./calendar";
import { calculateSessionAnalytics } from "./sessionAnalytics";

const HOUR = 3_600_000;
const local = (value) => Date.parse(`${value}-03:00`);
const november = { kind: "month", date: "2026-11-30" };
const december = { kind: "month", date: "2026-12-01" };
const custom = (startDate, endDate = startDate) => ({ kind: "custom", startDate, endDate });

function session(id, start = "2026-11-30T10:00", end = "2026-11-30T11:00", fields = {}) {
  return {
    id, personId: "p1", labId: "delta", pcNumber: 1, status: "closed",
    startedAt: local(start), endedAt: local(end),
    personAcademicSnapshot: { course: "curso-a", courseShift: "noite" },
    ...fields,
  };
}

function report(sessions, filters = {}, calendar) {
  return calculateSessionAnalytics(sessions, prepareAnalyticsFilters({ period: november, ...filters }, calendar));
}

describe("calendário analítico", () => {
  it("usa segunda-feira, meia-noite de Fortaleza e fim exclusivo", () => {
    const week = prepareAnalyticsFilters({ period: { kind: "week", date: "2026-11-29" } });
    expect(week.start).toBe(Date.parse("2026-11-23T03:00Z"));
    expect(week.end - week.start).toBe(7 * DAY);
    const customRange = prepareAnalyticsFilters({ period: custom("2026-11-30", "2026-12-01") });
    expect(customRange.start).toBe(local("2026-11-30T00:00"));
    expect(customRange.end).toBe(local("2026-12-02T00:00"));
  });

  it("usa as datas institucionais configuradas, inclusive na virada do ano", () => {
    const period = { kind: "semester", date: "2026-01-15" };
    const semester = { startDate: "2025-08-18", endDate: "2026-01-30" };
    expect(prepareAnalyticsFilters({ period }, { semesters: [semester] })).toMatchObject({
      start: local("2025-08-18T00:00"), end: local("2026-01-31T00:00"),
    });
    expect(() => prepareAnalyticsFilters({ period }, { semesters: [semester, semester] }))
      .toThrow(/único semestre/);
  });

  it.each([
    ["2026-01-01", "2026-01-01", "2026-07-01"],
    ["2026-06-30", "2026-01-01", "2026-07-01"],
    ["2026-07-01", "2026-07-01", "2027-01-01"],
    ["2026-12-31", "2026-07-01", "2027-01-01"],
  ])("resolve o semestre civil da data %s", (date, start, end) => {
    expect(prepareAnalyticsFilters({ period: { kind: "semester", date } })).toMatchObject({
      start: local(`${start}T00:00`), end: local(`${end}T00:00`),
    });
  });

  it("rejeita filtros inválidos e turno desconhecido", () => {
    expect(() => report([], { usageShift: "madrugada" })).toThrow(/turno de utilização/);
    expect(() => report([], { period: custom("2026-02-30") })).toThrow(/data válida/);
    expect(() => report([], { period: custom("2026-12-02", "2026-12-01") })).toThrow(/data final/);
    expect(() => report([], { timeRange: { start: "07:00", end: "07:00" } })).toThrow(/horários válida/);
  });
});

describe("indicadores de utilização", () => {
  it("retorna zeros, sete dias, dois laboratórios e 24 horas para a coleção vazia", () => {
    const result = report([]);
    expect(result).toMatchObject({
      accessCount: 0, distinctPersonCount: 0, durationSessionCount: 0,
      totalMilliseconds: 0, averageMilliseconds: 0, topComputers: [],
      monthly: [{ month: "2026-11", accessCount: 0, totalMilliseconds: 0 }],
    });
    expect(result.accessByWeekday.map(({ day }) => day)).toEqual(["seg", "ter", "qua", "qui", "sex", "sab", "dom"]);
    expect(result.accessByWeekday.every(({ accessCount }) => accessCount === 0)).toBe(true);
    expect(result.accessByLab).toEqual([
      { labId: "delta", accessCount: 0, percentage: 0 },
      { labId: "carnauba", accessCount: 0, percentage: 0 },
    ]);
    expect(result.usageByHour).toHaveLength(24);
  });

  it("calcula uma sessão encerrada e agrupa pelo dia e hora locais", () => {
    const result = report([session("a")]);
    expect(result).toMatchObject({
      accessCount: 1, distinctPersonCount: 1, durationSessionCount: 1,
      totalMilliseconds: HOUR, averageMilliseconds: HOUR,
      topComputers: [{ computerId: "delta_01", labId: "delta", pcNumber: 1, totalMilliseconds: HOUR }],
    });
    expect(result.accessByWeekday[0]).toEqual({ day: "seg", accessCount: 1 });
    expect(result.usageByHour[10]).toEqual({ hour: 10, totalMilliseconds: HOUR });
  });

  it("conta IDs internos distintos, permite acessos ativos e calcula percentuais por laboratório", () => {
    const result = report([
      session("a"), session("b", undefined, undefined, { status: "active", endedAt: null }),
      session("c", undefined, undefined, { personId: "p2", labId: "carnauba" }),
      session("d", undefined, undefined, { personId: "p2" }),
    ]);
    expect(result).toMatchObject({
      accessCount: 4, distinctPersonCount: 2, durationSessionCount: 3,
      totalMilliseconds: 3 * HOUR, averageMilliseconds: HOUR,
    });
    expect(result.accessByLab.map(({ percentage }) => percentage)).toEqual([75, 25]);
  });

  it("recorta a virada de mês e usa a mesma população no numerador e denominador", () => {
    const overnight = session("a", "2026-11-30T23:00", "2026-12-01T01:00");
    expect(report([overnight])).toMatchObject({ accessCount: 1, totalMilliseconds: HOUR });
    const result = report([
      overnight, session("b", "2026-12-01T03:00", "2026-12-01T06:00"),
      session("at-end", "2026-12-02T00:00", "2026-12-02T01:00"),
      session("ends-at-start", "2026-11-30T22:00", "2026-12-01T00:00"),
    ], { period: custom("2026-12-01") });
    expect(result).toMatchObject({
      accessCount: 1, distinctPersonCount: 1, totalMilliseconds: 4 * HOUR,
      durationSessionCount: 2, averageMilliseconds: 2 * HOUR,
    });
    expect(result.usageByHour[0].totalMilliseconds).toBe(HOUR);
    expect(result.usageByHour[23].totalMilliseconds).toBe(0);
    expect(report([overnight], { period: december })).toMatchObject({
      accessCount: 0, distinctPersonCount: 0, totalMilliseconds: HOUR, durationSessionCount: 1,
    });
  });

  it("combina curso histórico, laboratório, turno de uso e horário", () => {
    const result = report([
      session("a", "2026-11-30T07:30", "2026-11-30T09:30"),
      session("b", "2026-11-30T08:30", "2026-11-30T12:00"),
      session("c", "2026-11-30T08:30", "2026-11-30T09:30", { labId: "carnauba" }),
      session("d", "2026-11-30T08:30", "2026-11-30T09:30", { personAcademicSnapshot: { course: "curso-b" } }),
      session("e", "2026-11-30T08:30", "2026-11-30T09:30", { personAcademicSnapshot: undefined }),
    ], {
      course: "curso-a", labId: "delta", usageShift: "manha", timeRange: { start: "08:00", end: "10:00" },
    }, { usageShifts: { manha: { start: "07:00", end: "09:00" } } });
    expect(result).toMatchObject({
      accessCount: 1, durationSessionCount: 2, totalMilliseconds: 1.5 * HOUR, averageMilliseconds: 0.75 * HOUR,
    });
    expect(result.usageByHour[8].totalMilliseconds).toBe(1.5 * HOUR);
  });

  it("aplica uma faixa noturna recorrente e recorta os limites de um intervalo de datas", () => {
    const result = report([
      session("a", "2026-11-30T21:00", "2026-12-01T03:00"),
      session("b", "2026-12-01T02:00", "2026-12-01T03:00"),
    ], { period: custom("2026-11-30", "2026-12-01"), timeRange: { start: "22:00", end: "02:00" } });
    expect(result).toMatchObject({ accessCount: 0, durationSessionCount: 1, totalMilliseconds: 4 * HOUR });
    expect(result.monthly.map(({ totalMilliseconds }) => totalMilliseconds)).toEqual([2 * HOUR, 2 * HOUR]);
  });

  it("separa os turnos nas transições e preserva a madrugada no total geral", () => {
    const sessions = [
      session("midnight", "2026-11-30T00:00", "2026-11-30T06:00"),
      session("morning", "2026-11-30T06:00", "2026-11-30T12:00"),
      session("afternoon", "2026-11-30T12:00", "2026-11-30T18:00"),
      session("night", "2026-11-30T18:00", "2026-12-01T00:00"),
      session("cross-shift", "2026-11-30T11:00", "2026-11-30T13:00"),
    ];
    expect(report(sessions)).toMatchObject({ accessCount: 5, totalMilliseconds: 26 * HOUR });
    expect(report(sessions).usageByHour[0].totalMilliseconds).toBe(HOUR);
    expect(report(sessions, { usageShift: "manha" })).toMatchObject({ accessCount: 2, totalMilliseconds: 7 * HOUR });
    expect(report(sessions, { usageShift: "tarde" })).toMatchObject({ accessCount: 1, totalMilliseconds: 7 * HOUR });
    expect(report(sessions, { usageShift: "noite" })).toMatchObject({ accessCount: 1, totalMilliseconds: 6 * HOUR });
  });

  it("descarta durações inválidas e deduplica sessões pelo ID", () => {
    const closed = session("a");
    const result = report([
      { ...closed, status: "active", endedAt: null }, closed, { ...closed },
      session("b", undefined, undefined, { endedAt: null }),
      session("c", undefined, undefined, { endedAt: local("2026-11-30T09:00") }),
      session("d", undefined, undefined, { endedAt: local("2026-11-30T10:00") }),
      session("e", undefined, undefined, { startedAt: NaN }),
      session("f", undefined, undefined, { endedAt: Infinity }),
      session("", undefined, undefined),
    ]);
    expect(result).toMatchObject({ accessCount: 5, durationSessionCount: 1, totalMilliseconds: HOUR });
  });

  it("limita o ranking a cinco e desempata por laboratório e número de PC", () => {
    const result = report([
      ...[4, 3, 2, 1, 5].map((pcNumber) => session(`delta-${pcNumber}`, undefined, undefined, { pcNumber })),
      session("carnauba-1", undefined, undefined, { labId: "carnauba" }),
      session("delta-6", "2026-11-30T08:00", "2026-11-30T10:00", { pcNumber: 6 }),
    ]);
    expect(result.topComputers.map(({ computerId }) => computerId)).toEqual([
      "delta_06", "carnauba_01", "delta_01", "delta_02", "delta_03",
    ]);
  });

  it("reconcilia os totais com grupos em semanas e meses inclusive os vazios", () => {
    const result = report([
      session("a", "2026-11-29T23:00", "2026-11-30T01:00"),
      session("b", "2026-11-30T23:00", "2026-12-01T02:00"),
      session("c", "2027-01-04T10:00", "2027-01-04T11:00"),
    ], { period: custom("2026-11-29", "2027-02-01") });
    expect(result.monthly.map(({ month, totalMilliseconds }) => [month, totalMilliseconds])).toEqual([
      ["2026-11", 3 * HOUR], ["2026-12", 2 * HOUR], ["2027-01", HOUR], ["2027-02", 0],
    ]);
    expect(result.weekly.slice(0, 2)).toEqual([
      { week: "2026-11-23", accessCount: 1, totalMilliseconds: HOUR },
      { week: "2026-11-30", accessCount: 1, totalMilliseconds: 4 * HOUR },
    ]);
    for (const grouping of [result.weekly, result.monthly]) {
      expect(grouping.reduce((sum, row) => sum + row.accessCount, 0)).toBe(result.accessCount);
      expect(grouping.reduce((sum, row) => sum + row.totalMilliseconds, 0)).toBe(result.totalMilliseconds);
    }
    expect(result.usageByHour.reduce((sum, row) => sum + row.totalMilliseconds, 0)).toBe(result.totalMilliseconds);
  });
});

describe("agrupamento de instantes UTC em America/Fortaleza", () => {
  const utcSessions = [
    { id: "saturday", personId: "p1", labId: "delta", pcNumber: 1, status: "closed",
      startedAt: Date.parse("2026-11-29T02:30:00Z"), endedAt: Date.parse("2026-11-29T03:30:00Z") },
    { id: "sunday", personId: "p2", labId: "delta", pcNumber: 2, status: "closed",
      startedAt: Date.parse("2026-11-29T03:30:00Z"), endedAt: Date.parse("2026-11-29T04:00:00Z") },
  ];

  it("agrupa 02h30 UTC no sábado às 23h30 e 03h30 UTC no domingo à 00h30", () => {
    const result = report(utcSessions);
    expect(result.accessByWeekday.slice(5)).toEqual([
      { day: "sab", accessCount: 1 }, { day: "dom", accessCount: 1 },
    ]);
    expect(result.usageByHour.filter(({ totalMilliseconds }) => totalMilliseconds > 0)).toEqual([
      { hour: 0, totalMilliseconds: HOUR }, { hour: 23, totalMilliseconds: HOUR / 2 },
    ]);
  });

  it("recorta à meia-noite local e exclui acessos anteriores no dia seguinte", () => {
    const period = custom("2026-11-29");
    expect(prepareAnalyticsFilters({ period })).toMatchObject({
      start: Date.parse("2026-11-29T03:00:00Z"), end: Date.parse("2026-11-30T03:00:00Z"),
    });
    expect(report(utcSessions, { period })).toMatchObject({
      accessCount: 1, distinctPersonCount: 1, durationSessionCount: 2,
      totalMilliseconds: HOUR, averageMilliseconds: HOUR / 2,
    });
  });

  it("cruza a meia-noite na faixa personalizada e recorta a noite no limite local", () => {
    const timeRange = { start: "23:45", end: "00:45" };
    expect(report(utcSessions, { timeRange })).toMatchObject({
      accessCount: 1, totalMilliseconds: HOUR, durationSessionCount: 2,
    });
    const night = report(utcSessions, { timeRange, usageShift: "noite" });
    expect(night).toMatchObject({ accessCount: 0, totalMilliseconds: HOUR / 4, durationSessionCount: 1 });
    expect(night.usageByHour[0].totalMilliseconds).toBe(0);
  });
});

describe("agregados para os relatórios institucionais", () => {
  it("distingue cursos e tipos históricos sem somar usuários distintos entre grupos", () => {
    const student = (course) => ({ personAcademicSnapshot: { type: "student", course } });
    const result = report([
      session("a", undefined, undefined, student("direito")),
      session("b", undefined, undefined, student("direito")),
      session("c", undefined, undefined, student("pedagogia")),
      session("d", undefined, undefined, { ...student("curso-legado-inexistente"), personId: "p2", status: "active" }),
      session("e", undefined, undefined, { personId: "p3", personAcademicSnapshot: { type: "visitor", course: "direito" } }),
      session("f", undefined, undefined, { personId: "p4", personAcademicSnapshot: { course: "direito" } }),
    ]);
    expect(result.distinctPersonCount).toBe(4);
    expect(result.accessByCourse).toEqual([
      { courseId: "direito", accessCount: 2, distinctPersonCount: 1, totalMilliseconds: 2 * HOUR },
      { courseId: "pedagogia", accessCount: 1, distinctPersonCount: 1, totalMilliseconds: HOUR },
      { courseId: "unknown", accessCount: 1, distinctPersonCount: 1, totalMilliseconds: 0 },
    ]);
    expect(result.usageByPersonType).toEqual([
      { type: "student", accessCount: 4, distinctPersonCount: 2, totalMilliseconds: 3 * HOUR },
      { type: "visitor", accessCount: 1, distinctPersonCount: 1, totalMilliseconds: HOUR },
      { type: "unknown", accessCount: 1, distinctPersonCount: 1, totalMilliseconds: HOUR },
    ]);
  });

  it("mantém o visitante fora do filtro de curso e preserva duração por curso sem acesso iniciado", () => {
    const result = report([
      session("a", "2026-11-29T23:30", "2026-11-30T00:30", {
        personAcademicSnapshot: { type: "student", course: "direito" },
      }),
      session("b", undefined, undefined, { personAcademicSnapshot: { type: "visitor", course: "direito" } }),
    ], { period: custom("2026-11-30"), course: "direito" });
    expect(result.accessCount).toBe(0);
    expect(result.accessByCourse).toEqual([
      { courseId: "direito", accessCount: 0, distinctPersonCount: 0, totalMilliseconds: HOUR / 2 },
    ]);
    expect(result.usageByPersonType.find(({ type }) => type === "visitor").accessCount).toBe(0);
  });

  it("reconcilia faixas de turno e madrugada para sessões que cruzam as fronteiras", () => {
    const sessions = [
      session("a", "2026-11-29T23:30", "2026-11-30T00:30"),
      session("b", "2026-11-30T05:30", "2026-11-30T06:30"),
      session("c", "2026-11-30T11:30", "2026-11-30T12:30"),
      session("d", "2026-11-30T17:30", "2026-11-30T18:30"),
    ];
    const result = report(sessions);
    expect(result.usageByShift).toEqual([
      { shiftId: "manha", accessCount: 1, totalMilliseconds: HOUR },
      { shiftId: "tarde", accessCount: 1, totalMilliseconds: HOUR },
      { shiftId: "noite", accessCount: 1, totalMilliseconds: HOUR },
      { shiftId: "outside", accessCount: 1, totalMilliseconds: HOUR },
    ]);
    expect(result.totalMilliseconds).toBe(4 * HOUR);
    const morning = report(sessions, { usageShift: "manha" });
    expect(morning.usageByShift).toEqual([
      { shiftId: "manha", accessCount: 1, totalMilliseconds: HOUR },
      { shiftId: "tarde", accessCount: 0, totalMilliseconds: 0 },
      { shiftId: "noite", accessCount: 0, totalMilliseconds: 0 },
      { shiftId: "outside", accessCount: 0, totalMilliseconds: 0 },
    ]);
  });

  it("marca semanas e meses parciais sem preencher dias fora do recorte", () => {
    const crossing = session("a", "2026-11-30T23:30", "2026-12-01T00:30");
    expect(report([crossing], { period: custom("2026-11-30") }).evolution).toEqual({
      granularity: "weekly", rows: [{ period: "2026-11-30", accessCount: 1, totalMilliseconds: HOUR / 2, partial: true }],
    });
    expect(report([crossing], { period: custom("2026-11-30", "2027-01-02") }).evolution).toEqual({
      granularity: "monthly", rows: [
        { period: "2026-11", accessCount: 1, totalMilliseconds: HOUR / 2, partial: true },
        { period: "2026-12", accessCount: 0, totalMilliseconds: HOUR / 2, partial: false },
        { period: "2027-01", accessCount: 0, totalMilliseconds: 0, partial: true },
      ],
    });
  });

  it("mantém todos os computadores empatados na liderança mesmo além do top 5", () => {
    const sessions = Array.from({ length: 6 }, (_, index) =>
      session(`s${index}`, undefined, undefined, { pcNumber: index + 1 }));
    const result = report(sessions);
    expect(result.topComputers).toHaveLength(5);
    expect(result.leadingComputers.map(({ pcNumber }) => pcNumber)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
