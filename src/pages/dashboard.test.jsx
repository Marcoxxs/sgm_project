// @vitest-environment jsdom

import { act, StrictMode } from "react";
import { PDFDocument } from "pdf-lib";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readPage } from "../../tests/reports/readPage";
import App from "../App";
import { createStubAuthService } from "../auth/stubAuthService";
import { prepareAnalyticsFilters } from "../domain/analytics/calendar";
import { calculateSessionAnalytics } from "../domain/analytics/sessionAnalytics";
import { generateInstitutionalReport } from "../domain/reports";
import { createMemoryLabRepository } from "../services/repositories/memoryLabRepository";

vi.mock("../domain/reports", { spy: true });

const pdfButton = "Gerar Relatório (PDF)";
const generatePdf = vi.mocked(generateInstitutionalReport);
const timestamp = (date) => Date.parse(date);
const november = { period: { kind: "month", date: "2026-11-01" } };
const syntheticSessions = [
  {
    id: "session-1", personId: "person-1", labId: "delta", pcNumber: 3, status: "closed",
    startedAt: timestamp("2026-11-23T12:00:00Z"), endedAt: timestamp("2026-11-23T13:30:00Z"),
  },
  {
    id: "session-2", personId: "person-2", labId: "carnauba", pcNumber: 2, status: "closed",
    startedAt: timestamp("2026-11-24T12:00:00Z"), endedAt: timestamp("2026-11-24T12:30:00Z"),
  },
  {
    id: "session-3", personId: "person-1", labId: "delta", pcNumber: 3, status: "active",
    startedAt: timestamp("2026-11-23T14:00:00Z"), endedAt: null,
  },
];

function report(sessions = syntheticSessions) {
  return calculateSessionAnalytics(sessions, prepareAnalyticsFilters(november));
}

let container;
let root;

beforeEach(() => {
  generatePdf.mockClear();
  // UTC já está em dezembro, mas novembro ainda é o mês atual em Fortaleza.
  vi.spyOn(Date, "now").mockReturnValue(timestamp("2026-12-01T02:30:00Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query.includes("min-width"), addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  window.history.replaceState(null, "", "/dashboard");
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function open(load) {
  await act(async () => root.render(
    <StrictMode>
      <App repository={createMemoryLabRepository()} analyticsRepository={{ load }} authService={createStubAuthService()} />
    </StrictMode>,
  ));
}

function input(name) {
  const field = container.querySelector(`[name="${name}"]`);
  expect(field).toBeTruthy();
  return field;
}

function edit(name, value) {
  const field = input(name);
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set;
    setter.call(field, value);
    field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
}

function button(label) {
  const found = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent === label);
  expect(found).toBeTruthy();
  return found;
}

async function click(label) {
  await act(async () => button(label).click());
}

function cardValue(label) {
  const heading = [...container.querySelectorAll("h2")].find((element) => element.textContent === label);
  return heading?.parentElement.nextElementSibling.textContent;
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test("abre o mês atual em Fortaleza e usa o mesmo resultado nos indicadores, gráficos e ranking", async () => {
  const load = vi.fn().mockResolvedValue({ status: "ready", analytics: report() });
  await open(load);

  expect(load).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(november));
  expect(input("kind").value).toBe("month");
  expect(input("month").value).toBe("2026-11");
  expect([...input("usageShift").options].map(({ value }) => value)).toEqual(["", "manha", "tarde", "noite"]);
  expect(cardValue("Total de acessos")).toBe("3");
  expect(cardValue("Usuários distintos")).toBe("2");
  expect(cardValue("Tempo total de utilização")).toBe("2 h");
  expect(cardValue("Duração média")).toBe("1 h");

  const days = [...container.querySelectorAll('[aria-labelledby="weekday-chart"] li [tabindex]')];
  expect(days.map((day) => day.textContent)).toEqual(["seg2", "ter1", "qua0", "qui0", "sex0", "sab0", "dom0"]);
  expect(days[0].getAttribute("aria-label")).toBe("Segunda-feira · 2 acessos");
  const distribution = container.querySelector('[aria-labelledby="lab-chart"]');
  expect(distribution.textContent).toContain("Delta Lab2 acessos · 66,7%");
  expect(distribution.textContent).toContain("Carnaúba Lab1 acesso · 33,3%");
  expect(container.querySelector('[aria-labelledby="busiest-hours"] li').textContent).toBe("09h–10h1 h 30 min");
  expect([...container.querySelectorAll("tbody tr")].map((row) => row.textContent)).toEqual([
    "1PC 03Delta Lab1 h 30 min", "2PC 02Carnaúba Lab30 min",
  ]);
  expect(button(pdfButton).disabled).toBe(false);
  expect(container.textContent).not.toContain("Disponível em etapa posterior");
  expect(generatePdf).not.toHaveBeenCalled();
});

test("aplica filtros combinados somente ao enviar e limpa para o período padrão sem duplicar a consulta", async () => {
  const load = vi.fn().mockResolvedValue({ status: "empty", analytics: report([]) });
  await open(load);
  edit("kind", "custom");
  edit("startDate", "2026-08-04");
  edit("endDate", "2026-11-05");
  edit("course", "direito");
  edit("labId", "carnauba");
  edit("usageShift", "tarde");
  edit("startTime", "13:00");
  edit("endTime", "16:00");
  expect(load).toHaveBeenCalledTimes(1);

  await click("Filtrar");
  expect(load).toHaveBeenLastCalledWith({
    period: { kind: "custom", startDate: "2026-08-04", endDate: "2026-11-05" },
    course: "direito", labId: "carnauba", usageShift: "tarde", timeRange: { start: "13:00", end: "16:00" },
  });
  expect(container.textContent).toContain("Direito · Carnaúba Lab · Tarde · 13:00–16:00");
  await click("Filtrar");
  expect(load).toHaveBeenCalledTimes(2);
  await click("Limpar filtros");
  expect(load).toHaveBeenCalledTimes(3);
  expect(load).toHaveBeenLastCalledWith({ ...november, course: "", labId: "", usageShift: "", timeRange: null });
  expect(input("kind").value).toBe("month");
  expect(input("course").value).toBe("");
  expect(input("startTime").value).toBe("");
});

test("permite aplicar uma semana e selecionar o semestre e ano", async () => {
  const load = vi.fn().mockResolvedValue({ status: "empty", analytics: report([]) });
  await open(load);
  edit("kind", "week");
  edit("weekDate", "2026-11-18");
  await click("Filtrar");
  expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ period: { kind: "week", date: "2026-11-18" } }));
  expect(container.textContent).toContain("16/11/2026 a 22/11/2026");
  edit("kind", "semester");
  edit("semesterYear", "2025");
  edit("semester", "1");
  await click("Filtrar");
  expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ period: { kind: "semester", date: "2025-01-01" } }));
  expect(container.textContent).toContain("01/01/2025 a 30/06/2025");
});

test("mostra carregamento e estado vazio sem desenhar percentuais fictícios", async () => {
  const response = deferred();
  await open(() => response.promise);
  expect(container.querySelector('[role="status"]').textContent).toContain("Carregando dados");
  expect(button(pdfButton).disabled).toBe(true);
  expect(cardValue("Total de acessos")).toBeUndefined();
  await act(async () => response.resolve({ status: "empty", analytics: report([]) }));
  expect(container.textContent).toContain("Nenhum dado de utilização");
  expect(button(pdfButton).disabled).toBe(false);
  expect(cardValue("Total de acessos")).toBe("0");
  expect(container.querySelector('[aria-labelledby="lab-chart"]').textContent).not.toContain("%");
  expect(container.querySelector('[aria-labelledby="busiest-hours"]').textContent).toContain("Nenhum tempo");
});

test.each([
  ["permission-denied", "recusou a consulta"],
  ["failed-precondition", "índice analítico"],
  ["unavailable", "Não foi possível consultar"],
])("exibe falha %s sem zeros e permite tentar novamente", async (code, message) => {
  const load = vi.fn()
    .mockResolvedValueOnce({ status: "error", code })
    .mockResolvedValueOnce({ status: "ready", analytics: report() });
  await open(load);
  expect(container.querySelector('[role="alert"]').textContent).toContain(message);
  expect(button(pdfButton).disabled).toBe(true);
  expect(cardValue("Total de acessos")).toBeUndefined();
  await click("Tentar novamente");
  expect(load).toHaveBeenCalledTimes(2);
  expect(cardValue("Total de acessos")).toBe("3");
});

test("sinaliza resultado incompleto e orienta reduzir o intervalo", async () => {
  await open(async () => ({ status: "incomplete", maxSessions: 15_000 }));
  expect(container.querySelector('[role="alert"]').textContent).toMatch(/15\.000.*Reduza o intervalo/);
  expect(button(pdfButton).disabled).toBe(true);
  expect(cardValue("Total de acessos")).toBeUndefined();
  expect(container.querySelector('[aria-labelledby="lab-chart"]')).toBeNull();
});

test("sinaliza datas e horários inválidos sem disparar consulta", async () => {
  const load = vi.fn().mockResolvedValue({ status: "ready", analytics: report() });
  await open(load);
  edit("kind", "custom");
  edit("startDate", "2026-12-01");
  edit("endDate", "2026-11-01");
  await click("Filtrar");
  expect(container.querySelector('[role="alert"]').textContent).toContain("data final");
  edit("startDate", "2026-10-01");
  edit("startTime", "09:00");
  await click("Filtrar");
  expect(container.querySelector('[role="alert"]').textContent).toContain("dois horários");
  expect(load).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("01/11/2026 a 30/11/2026");
});

test("ignora respostas obsoletas depois de aplicar outro recorte", async () => {
  const older = deferred();
  const newer = deferred();
  const load = vi.fn().mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
  await open(load);
  edit("labId", "carnauba");
  await click("Filtrar");
  await click("Filtrar");
  expect(load).toHaveBeenCalledTimes(2);
  await act(async () => newer.resolve({ status: "ready", analytics: report(syntheticSessions.slice(1, 2)) }));
  expect(cardValue("Total de acessos")).toBe("1");
  await act(async () => older.resolve({ status: "ready", analytics: report() }));
  expect(cardValue("Total de acessos")).toBe("1");
  expect(container.querySelector('[aria-labelledby="lab-chart"]').textContent).toContain("Carnaúba Lab1 acesso · 100%");
});

function observeDownload() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const createObjectURL = vi.fn(() => "blob:sgmlab-teste");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
  const anchors = [];
  const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
    expect(this.isConnected).toBe(true);
    anchors.push(this);
  });
  return { createObjectURL, revokeObjectURL, anchors, anchorClick };
}

async function finishGeneration() {
  const promise = generatePdf.mock.results.at(-1).value;
  await act(async () => { await Promise.allSettled([promise]); });
  return promise;
}

test("baixa o PDF do recorte aplicado, com emissão atual, e libera a URL do arquivo", async () => {
  const download = observeDownload();
  const load = vi.fn(async (filters) => ({
    status: "ready",
    analytics: calculateSessionAnalytics(syntheticSessions, prepareAnalyticsFilters(filters)),
  }));
  await open(load);
  edit("kind", "custom");
  edit("startDate", "2026-11-23");
  edit("endDate", "2026-11-24");
  edit("labId", "delta");
  await click("Filtrar");
  edit("labId", "carnauba");
  edit("endDate", "2026-11-25");
  expect(cardValue("Total de acessos")).toBe("2");

  const issuedAt = timestamp("2026-12-02T03:15:00Z");
  vi.mocked(Date.now).mockReturnValue(issuedAt);
  act(() => button(pdfButton).click());
  const { bytes } = await finishGeneration();

  const { applied, issuedAt: capturedAt, synthetic } = generatePdf.mock.calls[0][0];
  expect(applied.filters).toBe(load.mock.calls[1][0]);
  expect(applied.result).toBe(await load.mock.results[1].value);
  expect(capturedAt).toBe(issuedAt);
  expect(synthetic).toBeUndefined();
  expect(load).toHaveBeenCalledTimes(2);

  expect(download.createObjectURL.mock.calls[0][0].type).toBe("application/pdf");
  expect(download.anchorClick).toHaveBeenCalledTimes(1);
  const [anchor] = download.anchors;
  expect(anchor.href).toBe("blob:sgmlab-teste");
  expect(anchor.download).toBe("SGMLab-Relatorio-2026-11-23_a_2026-11-24.pdf");
  expect(anchor.isConnected).toBe(false);
  await act(async () => vi.advanceTimersByTime(1000));
  expect(download.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:sgmlab-teste");

  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getSubject()).toBe("23/11/2026 a 24/11/2026");
  expect(pdf.getCreationDate().getTime()).toBe(issuedAt);
  const text = pdf.getPages().map((page) => readPage(page).text).join("\n");
  expect(text).toContain("02/12/2026 00:15");
  expect(text).toContain("Laboratório\nDelta Lab");
  expect(text).toContain("Total de acessos\n2");
  expect(text).not.toMatch(/Demonstração|Dados sintéticos/i);
  expect(document.body.textContent).toContain("Download do relatório iniciado.");
});

test("gera e baixa um relatório válido quando o recorte está vazio", async () => {
  const download = observeDownload();
  const load = vi.fn().mockResolvedValue({ status: "empty", analytics: report([]) });
  await open(load);
  act(() => button(pdfButton).click());
  const { bytes } = await finishGeneration();

  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(3);
  expect(readPage(pdf.getPage(1)).text).toContain("Não houve acessos iniciados nem tempo de utilização");
  expect(readPage(pdf.getPage(0)).text).not.toMatch(/Demonstração|Dados sintéticos/i);
  expect(download.anchorClick).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(1);
});

test("bloqueia cliques simultâneos e conserva o recorte já capturado enquanto outro é aplicado", async () => {
  const gate = deferred();
  const { generateInstitutionalReport: generate } = await vi.importActual("../domain/reports");
  generatePdf.mockImplementationOnce(async (input) => {
    await gate.promise;
    return generate(input);
  });
  const { anchors } = observeDownload();
  const load = vi.fn(async (filters) => ({
    status: "ready",
    analytics: calculateSessionAnalytics(syntheticSessions, prepareAnalyticsFilters(filters)),
  }));
  await open(load);
  act(() => {
    const action = button(pdfButton);
    action.click();
    action.click();
  });
  const busy = button("Gerando relatório...");
  expect(busy.disabled).toBe(true);
  expect(busy.getAttribute("aria-busy")).toBe("true");
  expect(busy.querySelector('[role="progressbar"]')).toBeTruthy();
  expect(generatePdf).toHaveBeenCalledTimes(1);

  edit("labId", "carnauba");
  await click("Filtrar");
  expect(cardValue("Total de acessos")).toBe("1");
  expect(button("Gerando relatório...").disabled).toBe(true);
  gate.resolve();
  const { bytes } = await finishGeneration();

  const pdf = await PDFDocument.load(bytes);
  const scope = readPage(pdf.getPage(1)).text;
  expect(scope).toContain("Laboratório\nTodos os laboratórios");
  expect(scope).toContain("Total de acessos\n3");
  expect(anchors).toHaveLength(1);
  expect(button(pdfButton).disabled).toBe(false);
  expect(load).toHaveBeenCalledTimes(2);
});

test("permite repetir depois de falha de geração preservando consulta e filtros", async () => {
  const download = observeDownload();
  const load = vi.fn().mockResolvedValue({ status: "ready", analytics: report() });
  generatePdf.mockRejectedValueOnce(new Error("Falha sintética de geração"));
  await open(load);

  await click(pdfButton);
  expect(document.body.textContent).toContain("Não foi possível gerar o relatório. Tente novamente.");
  expect(document.body.textContent).not.toContain("Download do relatório iniciado.");
  expect(download.anchorClick).not.toHaveBeenCalled();
  expect(button(pdfButton).disabled).toBe(false);
  expect(input("month").value).toBe("2026-11");
  expect(cardValue("Total de acessos")).toBe("3");

  act(() => button(pdfButton).click());
  await finishGeneration();
  expect(download.anchorClick).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(1);
});

test("trata falha ao iniciar o download sem informar sucesso e limpa os recursos temporários", async () => {
  const download = observeDownload();
  const load = vi.fn().mockResolvedValue({ status: "ready", analytics: report() });
  let failedAnchor;
  download.anchorClick.mockImplementationOnce(function () {
    failedAnchor = this;
    throw new Error("Falha sintética no download");
  });
  await open(load);

  act(() => button(pdfButton).click());
  await finishGeneration();
  expect(document.body.textContent).toContain("Não foi possível iniciar o download do relatório. Tente novamente.");
  expect(document.body.textContent).not.toContain("Download do relatório iniciado.");
  expect(failedAnchor.isConnected).toBe(false);
  await act(async () => vi.advanceTimersByTime(1000));
  expect(download.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:sgmlab-teste");
  expect(button(pdfButton).disabled).toBe(false);
  expect(load).toHaveBeenCalledTimes(1);
});
