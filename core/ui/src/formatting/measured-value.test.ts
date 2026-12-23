import { expect, test } from "bun:test";
import { formatDateTime } from "./date";
import { formatMeasuredValue } from "./measured-value";

test("a time is written on the viewer's clock, everything else as on the server", () => {
  const at = "2025-12-21T14:44:47Z";
  expect(formatMeasuredValue({ value: { type: "time", at } })).toBe(formatDateTime(at));
  expect(formatMeasuredValue({ value: { type: "number", value: 1240 } })).toBe("1,240");
  expect(formatMeasuredValue({ value: "Never" })).toBe("Never");
});
