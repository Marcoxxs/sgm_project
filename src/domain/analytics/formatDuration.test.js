import { expect, it } from "vitest";
import { prepareAnalyticsFilters } from "./calendar";
import { formatAnalyticsDuration } from "./formatDuration";
import { calculateSessionAnalytics } from "./sessionAnalytics";

it.each([
  [0, "0 s"], [499.9, "0 s"], [500, "1 s"], [59_499.9, "59 s"],
  [59_500, "1 min"], [3_599_500, "1 h"], [3_661_501, "1 h 1 min 2 s"],
])("arredonda %d ms para %s somente na apresentação", (milliseconds, text) => {
  expect(formatAnalyticsDuration(milliseconds)).toBe(text);
});

it("preserva frações no total e na média mesmo quando os valores exibidos não somam o total", () => {
  const start = Date.parse("2026-11-29T02:30:00Z");
  const sessions = [
    { pcNumber: 8, milliseconds: 100_200.25 }, { pcNumber: 8, milliseconds: 113_249.75 },
    { pcNumber: 3, milliseconds: 77_450 }, { pcNumber: 4, milliseconds: 48_450 },
  ].map(({ pcNumber, milliseconds }, index) => ({
    id: `session-${index}`, personId: `person-${index}`, labId: "delta", pcNumber, status: "closed",
    startedAt: start, endedAt: start + milliseconds,
  }));
  const filters = prepareAnalyticsFilters({ period: { kind: "month", date: "2026-11-28" } });
  const result = calculateSessionAnalytics(sessions, filters);

  expect(result.totalMilliseconds).toBe(339_350);
  expect(result.durationSessionCount).toBe(4);
  expect(result.averageMilliseconds).toBe(84_837.5);
  expect(result.topComputers.map(({ totalMilliseconds }) => totalMilliseconds)).toEqual([213_450, 77_450, 48_450]);
  expect(result.topComputers.reduce((sum, { totalMilliseconds }) => sum + totalMilliseconds, 0)).toBe(result.totalMilliseconds);
  expect(result.topComputers.map(({ totalMilliseconds }) => formatAnalyticsDuration(totalMilliseconds)))
    .toEqual(["3 min 33 s", "1 min 17 s", "48 s"]);
  expect(formatAnalyticsDuration(result.totalMilliseconds)).toBe("5 min 39 s");
  expect(formatAnalyticsDuration(result.averageMilliseconds)).toBe("1 min 25 s");
});
