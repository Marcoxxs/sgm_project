import { drawText, rectangle, wrapText } from "./drawing";
import { palette, paper } from "./theme";
import { percentage, reportNumber } from "../presentation";

const captionSize = 9;
const number = (value) => reportNumber.format(value);

function label(page, fonts, text, x, top, width, style = {}) {
  drawText(page, text, { x, top, width, font: fonts.regular, size: captionSize, ...style });
}

export function drawVerticalBars(flow, fonts, { title, rows, maximum, compact = false }) {
  const plotHeight = compact ? 71 : 91;
  flow.block(plotHeight + 73, (page, top) => {
    const plotX = paper.margin + 30;
    const plotWidth = paper.contentWidth - 30;
    const baseline = top + 41 + plotHeight;
    const slot = plotWidth / rows.length;
    const barWidth = Math.min(36, slot * 0.55);
    label(page, fonts, title, paper.margin, top, paper.contentWidth, { font: fonts.bold, size: 12 });
    label(page, fonts, number(maximum), paper.margin, baseline - plotHeight - 5, 29, { color: palette.muted });
    label(page, fonts, "0", paper.margin, baseline - 5, 28, { color: palette.muted });
    rectangle(page, plotX, baseline - plotHeight, plotWidth, 0.5, palette.line);
    rectangle(page, plotX, baseline, plotWidth, 0.7, palette.line);
    rows.forEach(({ label: text, value }, index) => {
      const x = plotX + index * slot;
      const barHeight = value ? Math.max(1, value / maximum * plotHeight) : 1;
      rectangle(page, x + (slot - barWidth) / 2, baseline - barHeight,
        barWidth, barHeight, value ? palette.blue : palette.line);
      const count = number(value);
      const countWidth = fonts.bold.widthOfTextAtSize(count, captionSize);
      label(page, fonts, count, x + (slot - countWidth) / 2, baseline - barHeight - 14, countWidth + 1, { font: fonts.bold });
      const textWidth = fonts.regular.widthOfTextAtSize(text, captionSize);
      label(page, fonts, text, x + (slot - textWidth) / 2, baseline + 8, textWidth + 1);
    });
  });
}

export function drawLabDonut(flow, fonts, rows, total) {
  flow.block(155, (page, top) => {
    label(page, fonts, "Distribuição dos acessos por laboratório", paper.margin, top, paper.contentWidth, { font: fonts.bold, size: 12 });
    const colors = [palette.blue, palette.teal];
    const centerX = paper.margin + 73;
    const centerTop = top + 82;
    const y = paper.height - centerTop;
    const radius = 52;
    let start = -Math.PI / 2;
    rows.forEach(({ percentage: share }, index) => {
      if (share === 0) return;
      if (share >= 100) {
        page.drawCircle({ x: centerX, y, size: radius, color: colors[index] });
        return;
      }
      const angle = share / 100 * 2 * Math.PI;
      const end = start + angle;
      const coordinate = (value) => `${(radius * Math.cos(value)).toFixed(5)} ${(radius * Math.sin(value)).toFixed(5)}`;
      page.drawSvgPath(`M 0 0 L ${coordinate(start)} A ${radius} ${radius} 0 ${angle > Math.PI ? 1 : 0} 1 ${coordinate(end)} Z`, {
        x: centerX, y, color: colors[index],
      });
      start = end;
    });
    page.drawCircle({ x: centerX, y, size: 34, color: palette.white });
    const totalLabel = number(total);
    const totalWidth = fonts.bold.widthOfTextAtSize(totalLabel, 17);
    label(page, fonts, totalLabel, centerX - totalWidth / 2, centerTop - 16, totalWidth + 1, { font: fonts.bold, size: 17 });
    label(page, fonts, "acessos", centerX - 16, centerTop + 5, 38, { color: palette.muted });
    const legendX = paper.margin + 162;
    rows.forEach((row, index) => {
      const rowTop = top + 45 + index * 43;
      rectangle(page, legendX, rowTop + 2, 11, 11, colors[index]);
      label(page, fonts, row.label, legendX + 21, rowTop, 250, { font: fonts.bold, size: 11 });
      label(page, fonts, `${number(row.accessCount)} ${row.accessCount === 1 ? "acesso" : "acessos"} · ${percentage(row.percentage)}`, legendX + 21, rowTop + 17, 250, { color: palette.muted });
    });
  });
}

export function drawHorizontalBars(flow, fonts, { title, rows, onlyIfFits = false }) {
  const labelWidth = 165;
  const barX = paper.margin + labelWidth + 9;
  const barWidth = paper.contentWidth - labelWidth - 125;
  const max = Math.max(...rows.map(({ value }) => value));
  const labels = rows.map(({ label: text }) => wrapText(text, fonts.regular, captionSize, labelWidth));
  const heights = labels.map((lines) => Math.max(20, lines.length * 12 + 5));
  const height = 29 + heights.reduce((sum, current) => sum + current, 0);
  if (onlyIfFits && height > flow.remaining) return;

  flow.block(height, (page, top) => {
    label(page, fonts, title, paper.margin, top, paper.contentWidth, { font: fonts.bold, size: 12 });
    let rowTop = top + 25;
    rows.forEach(({ value, formatted }, index) => {
      label(page, fonts, labels[index].join("\n"), paper.margin, rowTop, labelWidth, { lineHeight: 12 });
      rectangle(page, barX, rowTop + 2, barWidth, 8, palette.soft);
      rectangle(page, barX, rowTop + 2, Math.max(1, value / max * barWidth), 8, palette.blue);
      label(page, fonts, formatted, barX + barWidth + 9, rowTop, 100, { font: fonts.bold });
      rowTop += heights[index];
    });
  });
}
