import { drawLines, drawText, rectangle, wrapText } from "./drawing";
import { bodyText, palette, paper } from "./theme";

export function createPageFlow(document, fonts) {
  let page = null;
  let top = paper.contentTop;

  function newPage() {
    page = document.addPage(paper.size);
    top = paper.contentTop;
  }

  function text(value, style = {}) {
    const { after = 10, keepWithNext = 0, ...textStyle } = style;
    const options = { ...bodyText, font: fonts.regular, ...textStyle };
    const lines = wrapText(value, options.font, options.size, paper.contentWidth);
    if (!page || top >= paper.contentBottom) newPage();

    const keep = Math.min(lines.length * options.lineHeight + after + keepWithNext, paper.contentBottom - paper.contentTop);
    if (keepWithNext && top + keep > paper.contentBottom) newPage();

    for (const line of lines) {
      if (top + options.lineHeight > paper.contentBottom) newPage();
      drawLines(page, [line], { ...options, x: paper.margin, top });
      top += options.lineHeight;
    }
    top += after;
  }

  return {
    get page() { return page; },
    get top() { return top; },
    get remaining() { return paper.contentBottom - top; },
    block(height, draw) {
      if (height > paper.contentBottom - paper.contentTop) throw new RangeError("Bloco maior que a área útil.");
      if (!page || top + height > paper.contentBottom) newPage();
      draw(page, top);
      top += height;
    },
    advance(height) { top += height; },
    newPage,
    text,
    heading(value) {
      text(value, { font: fonts.bold, size: 22, lineHeight: 27, after: 14, keepWithNext: bodyText.lineHeight });
    },
  };
}

export function drawPageChrome(document, fonts, metadata) {
  const pages = document.getPages();
  pages.forEach((page, index) => {
    const onCover = index === 0;
    const color = onCover ? palette.white : palette.muted;
    if (!onCover) {
      drawText(page, "SGMLab  /  UESPI · Campus Parnaíba", {
        top: 38, font: fonts.bold, size: 10, color: palette.navy,
      });
      rectangle(page, paper.margin, 63, paper.contentWidth, 1, palette.line);
    }

    const footerTop = paper.height - 48;
    rectangle(page, paper.margin, footerTop - 9, paper.contentWidth, 1, onCover ? palette.blue : palette.line);
    drawText(page, metadata.synthetic ? "Demonstração · Dados sintéticos" : "Relatório de utilização dos laboratórios", {
      top: footerTop, font: fonts.regular, size: 9, color,
    });

    const pageLabel = `${index + 1} / ${pages.length}`;
    const labelWidth = fonts.regular.widthOfTextAtSize(pageLabel, 9);
    drawText(page, pageLabel, {
      x: paper.width - paper.margin - labelWidth, width: labelWidth + 1,
      top: footerTop, font: fonts.regular, size: 9, color,
    });
  });
}
