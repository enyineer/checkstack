import { describe, expect, it } from "bun:test";
import { readinessText } from "./schemas";

describe("readinessText (BC-50)", () => {
  it("names the location and what it lacks", () => {
    expect(readinessText({ location: "EU West", verdict: { code: "missing", needs: "browser" } })).toBe(
      "EU West has no browser installed.",
    );
    expect(readinessText({ location: "EU West", verdict: { code: "unsafe", needs: "browser" } })).toBe(
      "EU West cannot run a browser safely yet.",
    );
  });

  it("stays true for a report of an older satellite, without a code", () => {
    expect(readinessText({ location: "EU West", verdict: {} })).toBe("EU West cannot run this type of check yet.");
  });

  it("never speaks from the location's own point of view", () => {
    for (const code of ["missing", "unsafe", "failed", undefined] as const) {
      const text = readinessText({ location: "EU West", verdict: { ...(code ? { code } : {}), needs: "browser" } });
      expect(text.startsWith("EU West ")).toBe(true);
      expect(text).not.toMatch(/this server|this node|here/i);
    }
  });
});
