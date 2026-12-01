const number = new Intl.NumberFormat("pt-BR");

export function formatAnalyticsDuration(milliseconds) {
  const seconds = Math.round(milliseconds / 1000);
  if (seconds === 0) return "0 s";

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return [
    hours > 0 && `${number.format(hours)} h`,
    minutes > 0 && `${minutes} min`,
    seconds % 60 > 0 && `${seconds % 60} s`,
  ].filter(Boolean).join(" ");
}
