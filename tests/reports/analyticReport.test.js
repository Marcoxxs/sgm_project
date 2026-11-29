import { mkdirSync, writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { expect, it } from "vitest";
import { prepareAnalyticsFilters } from "../../src/domain/analytics/calendar";
import { formatAnalyticsDuration } from "../../src/domain/analytics/formatDuration";
import { calculateSessionAnalytics } from "../../src/domain/analytics/sessionAnalytics";
import { generateInstitutionalReport } from "../../src/domain/reports";
import { readPage } from "./readPage";

const issuedAt = Date.parse("2026-12-11T02:30:00Z");
const period = (startDate, endDate) => ({ kind: "custom", startDate, endDate });
const november = period("2026-11-03", "2026-11-28");
const personalIdentifier = "PESSOA-SINTETICA-PRIVADA";

function fixture(id, day, start, end, labId, pcNumber, { type = "student", course, personId = `${personalIdentifier}-${id}`, endDay = day } = {}) {
  const local = (date, time) => Date.parse(`${date}T${time}-03:00`);
  return {
    id, personId, labId, pcNumber, status: end ? "closed" : "active", personName: "NOME SINTÉTICO PRIVADO",
    startedAt: local(day, start), endedAt: end ? local(endDay, end) : null,
    personAcademicSnapshot: { type, course },
  };
}

const varied = [
  fixture("a", "2026-11-03", "06:15", "07:15", "delta", 8, { course: "direito", personId: personalIdentifier }),
  fixture("b", "2026-11-06", "12:30", "13:45", "carnauba", 3, { course: "pedagogia", personId: personalIdentifier }),
  fixture("c", "2026-11-09", "18:30", "20:00", "delta", 2, { course: "tecnologo-sistemas-computacao" }),
  fixture("d", "2026-11-14", "23:40", "00:50", "carnauba", 5, { type: "visitor", endDay: "2026-11-15" }),
  fixture("e", "2026-11-16", "02:00", "02:45", "delta", 8, { type: "visitor" }),
  fixture("f", "2026-11-17", "15:00", "16:00", "carnauba", 8, { course: "ciencias-da-computacao" }),
  fixture("g", "2026-11-20", "09:00", "10:00", "delta", 4, { course: "direito" }),
  fixture("h", "2026-11-21", "18:00", "18:45", "carnauba", 2, { course: null }),
  fixture("i", "2026-11-25", "16:00", "17:00", "delta", 1, { type: "unknown" }),
  fixture("j", "2026-11-26", "08:30", null, "carnauba", 5, { course: "tecnologo-sistemas-computacao" }),
];
const multimonth = [
  fixture("aug", "2026-08-31", "23:30", "00:30", "carnauba", 1, { course: "direito", endDay: "2026-09-01" }),
  fixture("sep", "2026-09-10", "09:00", "11:00", "delta", 4, { type: "visitor" }),
  fixture("oct", "2026-10-19", "13:00", "14:30", "delta", 5, { course: "direito" }),
  fixture("nov", "2026-11-09", "18:00", "20:00", "carnauba", 6, { course: "pedagogia" }),
];

async function produce(sessions, selectedPeriod = november, extraFilters = {}) {
  const filters = { period: selectedPeriod, ...extraFilters };
  const analytics = calculateSessionAnalytics(sessions, prepareAnalyticsFilters(filters));
  const status = analytics.accessCount || analytics.durationSessionCount ? "ready" : "empty";
  const { bytes } = await generateInstitutionalReport({ applied: { filters, result: { analytics, status } }, issuedAt, synthetic: true });
  const document = await PDFDocument.load(bytes);
  const pages = document.getPages().map(readPage);
  return { bytes, analytics, pages, text: pages.map(({ text }) => text).join("\n") };
}

function saveDemo(name, bytes) {
  if (process.env.SGMLAB_WRITE_PDF_DEMO !== "1") return;
  mkdirSync("artifacts", { recursive: true });
  writeFileSync(`artifacts/SGMLab-09B-demonstracao-${name}.pdf`, bytes);
}

function verifyPageNumbers(pages) {
  pages.forEach(({ text, operators }, index) => {
    expect(text).toContain(`${index + 1} / ${pages.length}`);
    expect(text).toContain("Dados sintéticos");
    expect(text.split("\n").length).toBeGreaterThan(4);
    expect(operators).not.toMatch(/\/[^\s]+ Do\b/);
  });
}

it("gera o relatório variado com totais reconciliados, tabelas acadêmicas e gráficos vetoriais", async () => {
  const { analytics, bytes, pages, text } = await produce(varied);
  verifyPageNumbers(pages);
  expect(analytics).toMatchObject({ accessCount: 10, distinctPersonCount: 9 });
  expect(text).toContain("Total de acessos\n10");
  expect(text).toContain("Usuários distintos\n9");
  expect(text).toContain(`Tempo total de utilização\n${formatAnalyticsDuration(analytics.totalMilliseconds)}`);
  expect(text).toContain("Delta Lab\n5 acessos · 50%\nCarnaúba Lab\n5 acessos · 50%");
  expect(text).toContain("Evolução semanal");
  expect(text).toContain("Fora dos turnos (00:00–06:00)\n1\n1 h 35 min");
  expect(text).toContain("Visitantes\n2\n2\n1 h 55 min");
  expect(text).toContain("Curso não identificado");
  expect(text).toMatch(/Tecnólogo em Sistemas de Computação\s+\(TSC\)/);
  expect(text).toContain("Delta Lab e Carnaúba Lab (5 acessos cada, em empate).");
  expect(text).not.toContain(personalIdentifier);
  expect(text).not.toContain("NOME SINTÉTICO PRIVADO");
  expect(text).not.toContain("undefined");
  expect(text).not.toContain("NaN");
  saveDemo("completa", bytes);
});

it("gera evolução mensal em ordem cronológica, recortando os meses de início e fim", async () => {
  const { analytics, bytes, pages, text } = await produce(multimonth, period("2026-08-20", "2026-12-10"));
  verifyPageNumbers(pages);
  expect(analytics.evolution.granularity).toBe("monthly");
  expect(text).toContain("Evolução mensal · acessos");
  expect(text).toContain("08/2026 (parcial)\n1\n30 min\n09/2026\n1\n2 h 30 min");
  expect(text).toContain("12/2026 (parcial)\n0\n0 s");
  expect(text).not.toContain("Evolução semanal");
  saveDemo("multimensal", bytes);
});

it("gera um relatório vazio com escopo e metodologia e sem gráficos fabricados", async () => {
  const { bytes, pages, text } = await produce([]);
  verifyPageNumbers(pages);
  expect(pages).toHaveLength(3);
  expect(text).toContain("Não houve acessos iniciados nem tempo de utilização");
  expect(text).toContain("Total de acessos\n0");
  expect(text).toContain("Síntese dos resultados e metodologia");
  expect(text).not.toContain("Maior número por");
  expect(text).not.toContain("Distribuição dos acessos por laboratório");
  saveDemo("sem-registros", bytes);
});

it("trata recortes de visitantes com sessão ativa, um laboratório e nenhum curso ou tempo", async () => {
  const sessions = [fixture("active", "2026-11-12", "08:00", null, "carnauba", 3, { type: "visitor" })];
  const { pages, text } = await produce(sessions, november, { labId: "carnauba" });
  verifyPageNumbers(pages);
  expect(text).toContain("Carnaúba Lab\n1 acesso · 100%");
  expect(text).toContain("Visitantes\n1\n1\n0 s");
  expect(text).toContain("Nenhum computador com tempo consolidado");
  expect(text).not.toContain("Maior tempo por faixa horária");
  expect(text).not.toContain("Maior número por curso identificado");
});

it("pagina séries longas sem cortar o gráfico ou a tabela, com cabeçalhos repetidos", async () => {
  const { pages, text } = await produce(multimonth, period("2024-01-04", "2027-01-28"));
  verifyPageNumbers(pages);
  expect(pages.length).toBeGreaterThan(6);
  expect(text).toContain("Evolução mensal (continuação)");
  expect(text.match(/Mês\nAcessos\nTempo no recorte/g).length).toBeGreaterThan(1);
  expect(text).toContain("01/2027 (parcial)");
});
