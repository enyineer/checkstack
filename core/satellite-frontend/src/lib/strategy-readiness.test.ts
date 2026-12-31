import { describe, expect, it } from "bun:test";
import { unreadyStrategies } from "./strategy-readiness";

const browser = {
  ready: false,
  reason: "No browser is installed here.",
  label: "Browser",
} as const;

const unready = (strategyReadiness: Parameters<typeof unreadyStrategies>[0]["satellite"]["strategyReadiness"]) =>
  unreadyStrategies({ satellite: { name: "EU West", strategyReadiness } });

describe("unreadyStrategies", () => {
  it("lists only check types reported as not ready, and says what to do", () => {
    expect(
      unready({
        "healthcheck-http.http": { ready: true, label: "HTTP" },
        "healthcheck-browser.browser": { ...browser, code: "missing", needs: "browser" },
      }),
    ).toEqual([
      {
        id: "healthcheck-browser.browser",
        label: "Browser",
        reason: "EU West has no browser installed. Start it from the image with a browser.",
      },
    ]);
  });

  it("never repeats what the satellite says about itself, also for an older one without a code", () => {
    for (const code of ["missing", "unsafe", "failed", undefined] as const) {
      const [entry] = unready({ b: { ...browser, ...(code ? { code, needs: "browser" } : {}) } });
      expect(entry?.reason).toStartWith("EU West ");
      expect(entry?.reason).not.toMatch(/this server|\bhere\b/i);
    }
  });

  it("reports nothing for a satellite that never reported", () => {
    expect(unready({})).toEqual([]);
  });
});
