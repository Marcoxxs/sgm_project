import { bodyText, paper } from "./theme";

export function wrapText(text, font, size, width) {
  if (!Number.isFinite(width) || width <= 0) throw new RangeError("A largura do texto deve ser positiva.");
  const fits = (value) => font.widthOfTextAtSize(value, size) <= width;
  return String(text).normalize("NFC").split("\n").flatMap((paragraph) => {
    const words = paragraph.trim().split(/\s+/u);
    const lines = [];
    let line = "";
    for (const word of words) {
      const combined = line ? `${line} ${word}` : word;
      if (fits(combined)) {
        line = combined;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const character of word) {
        if (line && !fits(line + character)) {
          lines.push(line);
          line = "";
        }
        line += character;
      }
    }
    return [...lines, line];
  });
}

export function rectangle(page, x, top, width, height, color) {
  page.drawRectangle({ x, y: paper.height - top - height, width, height, color });
}

export function drawLines(page, lines, { x, top, font, size, lineHeight, color }) {
  lines.forEach((line, index) => {
    if (!line) return;
    page.drawText(line, {
      x, y: paper.height - top - size - index * lineHeight, font, size, color,
    });
  });
}

export function drawText(page, text, { x = paper.margin, top, width = paper.contentWidth, font, ...style }) {
  const options = { ...bodyText, ...style, x, top, font };
  const lines = wrapText(text, font, options.size, width);
  drawLines(page, lines, options);
  return lines.length * options.lineHeight;
}
