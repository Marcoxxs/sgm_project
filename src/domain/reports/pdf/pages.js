import { drawText, rectangle } from "./drawing";
import { drawTable } from "./table";
import { reportNumber } from "../presentation";
import { palette, paper } from "./theme";

export function composeCover(document, fonts, metadata) {
  const page = document.addPage(paper.size);
  const text = (value, top, style = {}) => drawText(page, value, {
    top, font: fonts.regular, color: palette.white, ...style,
  });

  rectangle(page, 0, 0, paper.width, paper.height, palette.navy);
  rectangle(page, 0, 0, paper.width, 9, palette.blue);
  text(metadata.institution, 67, { font: fonts.bold, size: 15 });
  text(metadata.campus, 92, { size: 12 });

  if (metadata.synthetic) {
    rectangle(page, paper.margin, 139, 242, 30, palette.soft);
    text("DEMONSTRAÇÃO · DADOS SINTÉTICOS", 147, {
      x: paper.margin + 10, font: fonts.bold, size: 10, color: palette.navy,
    });
  }

  text(metadata.system, 227, { font: fonts.bold, size: 45, lineHeight: 49 });
  text(metadata.systemName, 293, { size: 14, lineHeight: 19 });
  rectangle(page, paper.margin, 368, 54, 4, palette.blue);
  text(metadata.title, 397, { font: fonts.bold, size: 34, lineHeight: 39, width: 410 });

  rectangle(page, paper.margin, 634, paper.contentWidth, 1, palette.blue);
  text("Período analisado", 655, { font: fonts.bold, size: 11 });
  text(metadata.period, 676, { size: 14 });
  text("Emissão · Horário de Fortaleza", 718, { font: fonts.bold, size: 11 });
  text(metadata.issueLabel, 739, { size: 12 });
}

export function composeScope(flow, fonts, { metadata, status, analytics, formattedDurations }) {
  flow.heading("Escopo do relatório");
  flow.text(`Período analisado de ${metadata.period}.`);
  if (status === "empty") flow.text("Não houve acessos iniciados nem tempo de utilização no recorte aplicado.");
  drawTable(flow, fonts, [{ label: "Filtro", weight: 2 }, { label: "Recorte aplicado", weight: 5 }], [
    ["Período", metadata.filters.period],
    ["Curso", metadata.filters.course],
    ["Laboratório", metadata.filters.lab],
    ["Turno de utilização", metadata.filters.shift],
    ["Intervalo de horários", metadata.filters.hours],
  ]);
  flow.text(`Fuso de referência ${metadata.timeZone}.`, { color: palette.muted, size: 10 });

  const indicators = [
    ["Total de acessos", reportNumber.format(analytics.accessCount), "Sessões iniciadas no recorte"],
    ["Usuários distintos", reportNumber.format(analytics.distinctPersonCount), "Pessoas com acessos no recorte"],
    ["Tempo total de utilização", formattedDurations.total, "Tempo de sessões encerradas no recorte"],
    ["Duração média", formattedDurations.average, "Por sessão encerrada com tempo no recorte"],
  ];
  flow.block(169, (page, top) => {
    const gap = 12;
    const width = (paper.contentWidth - gap) / 2;
    indicators.forEach(([label, value, detail], index) => {
      const x = paper.margin + (index % 2) * (width + gap);
      const y = top + Math.floor(index / 2) * 83;
      const style = { x: x + 12, width: width - 24, font: fonts.bold };
      rectangle(page, x, y, width, 72, palette.soft);
      drawText(page, label, { ...style, top: y + 9, size: 10, color: palette.blue });
      drawText(page, value, { ...style, top: y + 24, size: 21 });
      drawText(page, detail, { ...style, top: y + 53, font: fonts.regular, size: 9, color: palette.muted });
    });
  });
}
