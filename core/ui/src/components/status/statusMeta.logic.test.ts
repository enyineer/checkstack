import { describe, expect, it } from "bun:test";
import { statusMetaText } from "./statusMeta.logic";

const now = new Date("2026-12-08T14:22:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

describe("statusMetaText", () => {
  it("says the status word and how long it has held", () => {
    expect(statusMetaText({ status: "degraded", since: ago(41 * 60_000), now })).toBe(
      "degraded 41 min",
    );
    expect(statusMetaText({ status: "down", since: ago(2 * 3_600_000), now })).toBe("down 2 h");
  });
  it("falls back to the word alone when the start is unknown", () => {
    expect(statusMetaText({ status: "down", since: null, now })).toBe("down");
    expect(statusMetaText({ status: "nodata", now })).toBe("no data");
  });
  it("is empty for up", () => {
    expect(statusMetaText({ status: "up", since: ago(60_000), now })).toBe("");
  });
});
