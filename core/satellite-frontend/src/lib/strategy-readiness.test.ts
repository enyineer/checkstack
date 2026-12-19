import { describe, expect, it } from "bun:test";
import { unreadyStrategies } from "./strategy-readiness";

describe("unreadyStrategies", () => {
  it("lists only strategies reported not ready, by label", () => {
    expect(
      unreadyStrategies({
        strategyReadiness: {
          "healthcheck-http.http": { ready: true, label: "HTTP" },
          "healthcheck-browser.browser": {
            ready: false,
            reason: "Browser unavailable: no browser",
            label: "Browser",
          },
        },
      }),
    ).toEqual([
      {
        id: "healthcheck-browser.browser",
        label: "Browser",
        reason: "Browser unavailable: no browser",
      },
    ]);
  });

  it("reports nothing for a satellite that never reported", () => {
    expect(unreadyStrategies({ strategyReadiness: {} })).toEqual([]);
  });
});
