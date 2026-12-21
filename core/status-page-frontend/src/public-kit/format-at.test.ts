import { describe, expect, test } from "bun:test";
import { formatAt, formatAtRange } from "./format-at";

describe("formatAt", () => {
  test("names the time zone it is shown in", () => {
    expect(formatAt("2026-12-21T15:37:00Z")).toMatch(/[A-Z]{3,5}|GMT[+-]\d/);
  });
});

describe("formatAtRange", () => {
  test("writes the date once for a window inside one day", () => {
    const text = formatAtRange({
      from: "2026-12-21T17:37:00Z",
      to: "2026-12-21T18:37:00Z",
    });
    expect(text.match(/2026/g)?.length).toBe(1);
    expect(text).toContain(" - ");
  });

  test("keeps both dates when the window spans days", () => {
    const text = formatAtRange({
      from: "2026-12-21T10:00:00Z",
      to: "2026-12-23T10:00:00Z",
    });
    expect(text.match(/2026/g)?.length).toBe(2);
  });
});
