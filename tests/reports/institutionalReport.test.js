import { mkdirSync, writeFileSync } from "node:fs";
import { PDFArray, PDFDocument, PageSizes, StandardFonts, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { prepareAnalyticsFilters } from "../../src/domain/analytics/calendar";
import { calculateSessionAnalytics } from "../../src/domain/analytics/sessionAnalytics";
import { generateInstitutionalReport } from "../../src/domain/reports";
import { createPageFlow, drawPageChrome } from "../../src/domain/reports/pdf/layout";
import { composeCover } from "../../src/domain/reports/pdf/pages";
import { drawTable } from "../../src/domain/reports/pdf/table";
import { prepareInstitutionalReport } from "../../src/domain/reports/reportData";

const issuedAt = Date.parse("2026-12-01T02:30:00Z");
const filters = {
  period: { kind: "custom", startDate: "2026-11-01", endDate: "2026-11-30" },
  course: "ciencias-da-computacao", labId: "carnauba", usageShift: "noite",
  timeRange: { start: "20:00", end: "22:00" },
};

function reportInput(hasSessions = true) {
  const syntheticSession = {
    id: "sessao-sintetica", personId: "pessoa-sintetica", labId: "carnauba", pcNumber: 1, status: "closed",
    startedAt: Date.parse("2026-11-25T00:00:00Z"),
    endedAt: Date.parse("2026-11-25T00:02:30.750Z"),
    personAcademicSnapshot: { course: "ciencias-da-computacao" },
  };
  const analytics = calculateSessionAnalytics(hasSessions ? [syntheticSession] : [], prepareAnalyticsFilters(filters));
  return { applied: { filters, result: { status: hasSessions ? "ready" : "empty", analytics } }, issuedAt, synthetic: true };
}

function readPage(page) {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => page.doc.context.lookup(ref)) : [contents];
  const operators = streams.map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString()).join("\n");
  const decode = new TextDecoder("windows-1252");
  const text = [...operators.matchAll(/<([0-9A-F]+)> Tj/g)].map(([, hex]) => decode.decode(Buffer.from(hex, "hex"))).join("\n");
  return { operators, text };
}

describe("contrato dos relatórios institucionais", () => {
  it("usa o snapshot aplicado, preserva a precisão do motor e descarta campos fora do contrato", () => {
    const input = reportInput();
    const { analytics } = input.applied.result;
    analytics.personName = "IDENTIFICADOR DE TESTE";
    analytics.topComputers[0].personId = "IDENTIFICADOR DE TESTE";
    const report = prepareInstitutionalReport(input);
    expect(report.analytics).toMatchObject({ accessCount: 1, totalMilliseconds: 150_750, averageMilliseconds: 150_750 });
    expect(report.formattedDurations).toEqual({ total: "2 min 31 s", average: "2 min 31 s" });
    expect(report.analytics).not.toBe(analytics);
    expect(report.analytics.topComputers[0]).not.toBe(analytics.topComputers[0]);
    expect(JSON.stringify(report)).not.toContain("IDENTIFICADOR DE TESTE");
    expect(report.metadata).toMatchObject({
      period: "01/11/2026 a 30/11/2026", issueLabel: "30/11/2026 23:30", timeZone: "America/Fortaleza",
      filename: "SGMLab-demonstracao-2026-11-01-a-2026-11-30.pdf",
      filters: {
        period: "Personalizado", course: "Ciências da Computação", lab: "Carnaúba Lab",
        shift: "Noite (18:00–00:00)", hours: "20:00–22:00",
      },
    });
  });

  it.each(["loading", "error", "incomplete"])("rejeita o estado %s antes da composição", async (status) => {
    const input = reportInput();
    input.applied.result.status = status;
    await expect(generateInstitutionalReport(input)).rejects.toThrow(/concluída e completa/);
  });

  it("rejeita um resultado sem uma das séries", () => {
    const input = reportInput();
    delete input.applied.result.analytics.monthly;
    expect(() => prepareInstitutionalReport(input)).toThrow(/sem a série monthly/);
  });

  it("rejeita séries fixas truncadas", () => {
    const input = reportInput();
    input.applied.result.analytics.usageByHour.pop();
    expect(() => prepareInstitutionalReport(input)).toThrow(/usageByHour incompleta/);
  });
});

describe("composição do PDF", () => {
  it("gera capa e escopo em A4 com texto selecionável, vetores e numeração, usando dados sintéticos", async () => {
    const { bytes, filename } = await generateInstitutionalReport(reportInput());
    const document = await PDFDocument.load(bytes);
    expect(filename).toBe("SGMLab-demonstracao-2026-11-01-a-2026-11-30.pdf");
    expect(document.getTitle()).toBe("Relatório de utilização dos laboratórios");
    expect(document.getSubject()).toBe("Demonstração · Dados sintéticos");
    expect(document.getCreationDate().getTime()).toBe(issuedAt);
    expect(document.getPageCount()).toBe(2);
    for (const page of document.getPages()) {
      expect(page.getSize()).toEqual({ width: PageSizes.A4[0], height: PageSizes.A4[1] });
    }

    const [cover, scope] = document.getPages().map(readPage);
    expect(cover.text).toContain("Universidade Estadual do Piauí");
    expect(cover.text).toContain("Campus Parnaíba");
    expect(cover.text).toContain("DEMONSTRAÇÃO · DADOS SINTÉTICOS");
    expect(cover.text).toContain("01/11/2026 a 30/11/2026");
    expect(cover.text).toContain("30/11/2026 23:30");
    expect(cover.text).toContain("1 / 2");
    expect(cover.operators).toContain(" m\n");
    expect(scope.text).toContain("Ciências da Computação");
    expect(scope.text).toContain("Carnaúba Lab");
    expect(scope.text).toContain("Noite (18:00–00:00)");
    expect(scope.text).toContain("Fuso de referência America/Fortaleza.");
    expect(scope.text).toContain("Demonstração · Dados sintéticos");
    expect(scope.text).toContain("2 / 2");

    if (process.env.SGMLAB_WRITE_PDF_DEMO === "1") {
      mkdirSync("artifacts", { recursive: true });
      writeFileSync("artifacts/SGMLab-09A-demonstracao.pdf", bytes);
    }
  });

  it("descreve o recorte vazio sem reservar páginas para dados ausentes", async () => {
    const { bytes } = await generateInstitutionalReport(reportInput(false));
    const document = await PDFDocument.load(bytes);
    expect(document.getPageCount()).toBe(2);
    expect(readPage(document.getPage(1)).text).toContain("Não houve acessos iniciados nem tempo de utilização no recorte aplicado.");
  });

  it("pagina uma tabela com cabeçalhos repetidos e mantém uma célula longa na área de conteúdo", async () => {
    const { metadata } = prepareInstitutionalReport(reportInput());
    const document = await PDFDocument.create();
    const fonts = {
      regular: await document.embedFont(StandardFonts.Helvetica),
      bold: await document.embedFont(StandardFonts.HelveticaBold),
    };
    composeCover(document, fonts, metadata);
    const flow = createPageFlow(document, fonts);
    drawTable(flow, fonts, [{ label: "Faixa" }, { label: "Valor" }], []);
    expect(document.getPageCount()).toBe(1);
    const rows = Array.from({ length: 32 }, (_, index) => [`Faixa ${index + 1}`, "Valor sintético"]);
    rows.push(["Célula longa", `${"Linha sintética\n".repeat(52)}Última linha`]);
    drawTable(flow, fonts, [{ label: "Faixa" }, { label: "Valor" }], rows);
    drawPageChrome(document, fonts, metadata);
    const loaded = await PDFDocument.load(await document.save());
    const count = loaded.getPageCount();
    expect(count).toBeGreaterThan(2);
    loaded.getPages().slice(1).forEach((page, index) => {
      const { text } = readPage(page);
      expect(text).toContain("Faixa\nValor");
      expect(text).toContain(`${index + 2} / ${count}`);
    });
    expect(loaded.getPages().slice(1).map((page) => readPage(page).text).join("\n")).toContain("Faixa 32");
    expect(readPage(loaded.getPage(count - 1)).text).toContain("Última linha");
  });
});
