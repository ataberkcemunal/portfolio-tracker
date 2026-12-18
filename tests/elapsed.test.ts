import { expect, test } from "vitest";
import { elapsed } from "../app/ui";

test.each([
  ["2026-12-16", "2026-12-16", "Bugün"],
  ["2026-12-31", "2027-01-01", "1 günde"],
  ["2026-09-04", "2026-12-16", "3 ay 12 günde"],
  ["2026-01-31", "2026-02-28", "1 ayda"],
  ["2024-02-29", "2025-02-28", "1 yılda"],
  ["2024-01-31", "2025-03-01", "1 yıl 1 ay 1 günde"],
])("elapsed %s – %s", (from, to, label) => {
  expect(elapsed(from, to)).toBe(label);
});
