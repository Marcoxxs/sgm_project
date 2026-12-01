import { PageSizes, rgb } from "pdf-lib";

function color(hex) {
  const parts = hex.match(/../g).map((part) => Number.parseInt(part, 16) / 255);
  return rgb(...parts);
}

export const paper = {
  size: PageSizes.A4,
  width: PageSizes.A4[0],
  height: PageSizes.A4[1],
  margin: 48,
  contentTop: 91,
  contentBottom: PageSizes.A4[1] - 70,
  contentWidth: PageSizes.A4[0] - 96,
};

export const palette = {
  navy: color("122746"),
  blue: color("2055C5"),
  teal: color("17786F"),
  muted: color("51647D"),
  line: color("DFE7F1"),
  soft: color("EEF4FF"),
  white: rgb(1, 1, 1),
};

export const bodyText = { size: 11, lineHeight: 16, color: palette.navy };
