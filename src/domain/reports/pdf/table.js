import { drawLines, rectangle, wrapText } from "./drawing";
import { palette, paper } from "./theme";

const paddingX = 10;
const paddingY = 6;
const size = 10;
const lineHeight = 14;
const maxPageHeight = paper.contentBottom - paper.contentTop;

export function drawTable(flow, fonts, columns, rows) {
  if (!rows.length) return;

  const totalWeight = columns.reduce((sum, { weight = 1 }) => sum + weight, 0);
  const widths = columns.map(({ weight = 1 }) => paper.contentWidth * weight / totalWeight);
  const wrapRow = (cells, font) => widths.map((width, index) =>
    wrapText(cells[index], font, size, width - 2 * paddingX),
  );
  const headings = wrapRow(columns.map(({ label }) => label), fonts.bold);
  const lineCount = (cells) => Math.max(...cells.map((cell) => cell.length));
  const headingLines = lineCount(headings);
  const height = (lines) => 2 * paddingY + lines * lineHeight;
  const headingHeight = height(headingLines);

  function drawRow(cells, count, font, fill) {
    const top = flow.top;
    const rowHeight = height(count);
    if (fill) rectangle(flow.page, paper.margin, top, paper.contentWidth, rowHeight, fill);
    let x = paper.margin;
    cells.forEach((lines, index) => {
      drawLines(flow.page, lines, { x: x + paddingX, top: top + paddingY, font, size, lineHeight, color: palette.navy });
      x += widths[index];
    });
    rectangle(flow.page, paper.margin, top + rowHeight - 0.5, paper.contentWidth, 0.5, palette.line);
    flow.advance(rowHeight);
  }

  function drawHeader() {
    drawRow(headings, headingLines, fonts.bold, palette.soft);
  }

  const maximumLines = Math.floor((maxPageHeight - headingHeight - 2 * paddingY) / lineHeight);
  if (maximumLines < 1) throw new RangeError("O cabeçalho da tabela excede a área útil da página.");

  const firstRow = wrapRow(rows[0], fonts.regular);
  const firstRowHeight = height(Math.min(maximumLines, lineCount(firstRow)));
  if (!flow.page || flow.top + headingHeight + firstRowHeight > paper.contentBottom) flow.newPage();
  drawHeader();

  rows.forEach((row, rowIndex) => {
    const cells = rowIndex === 0 ? firstRow : wrapRow(row, fonts.regular);
    const totalLines = lineCount(cells);
    const needed = height(Math.min(totalLines, maximumLines));
    if (flow.top + needed > paper.contentBottom) {
      flow.newPage();
      drawHeader();
    }
    for (let offset = 0; offset < totalLines; offset += maximumLines) {
      if (offset > 0) {
        flow.newPage();
        drawHeader();
      }
      const chunk = cells.map((lines) => lines.slice(offset, offset + maximumLines));
      drawRow(chunk, Math.min(maximumLines, totalLines - offset), fonts.regular);
    }
  });
  flow.advance(12);
}
