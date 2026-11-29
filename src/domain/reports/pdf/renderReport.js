import { PDFDocument, StandardFonts } from "pdf-lib";
import { composeAcademic, composeDistribution, composeSynthesis, composeTemporal } from "./analyticPages";
import { composeCover, composeScope } from "./pages";
import { createPageFlow, drawPageChrome } from "./layout";

export async function renderInstitutionalReport(report) {
  const { metadata } = report;
  const document = await PDFDocument.create({ updateMetadata: false });
  document.setTitle(metadata.title);
  document.setAuthor(`${metadata.institution} · ${metadata.campus}`);
  document.setCreator(metadata.system);
  document.setLanguage("pt-BR");
  document.setSubject(metadata.synthetic ? "Demonstração · Dados sintéticos" : metadata.period);
  document.setCreationDate(new Date(metadata.issuedAt));
  document.setModificationDate(new Date(metadata.issuedAt));

  const fonts = {
    regular: await document.embedFont(StandardFonts.Helvetica),
    bold: await document.embedFont(StandardFonts.HelveticaBold),
  };
  composeCover(document, fonts, metadata);
  const flow = createPageFlow(document, fonts);
  composeScope(flow, fonts, report);
  if (report.status !== "empty") {
    for (const compose of [composeDistribution, composeTemporal, composeAcademic]) {
      flow.newPage();
      compose(flow, fonts, report);
    }
  }
  flow.newPage();
  composeSynthesis(flow, fonts, report);
  drawPageChrome(document, fonts, metadata);
  return document.save();
}
