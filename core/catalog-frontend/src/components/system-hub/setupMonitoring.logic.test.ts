import { describe, expect, it } from "bun:test";
import { setupShortcuts, setupText } from "./setupMonitoring.logic";

describe("setupShortcuts", () => {
  it("offers the first steps whose tabs exist", () => {
    const shortcuts = setupShortcuts({
      availableTabs: new Set(["checks", "slos", "dependencies", "settings"]),
      canManageSystem: true,
    });
    expect(shortcuts.map((s) => s.id)).toEqual(["check", "slo", "dependency"]);
  });

  it("skips a step whose plugin tab is missing", () => {
    const shortcuts = setupShortcuts({
      availableTabs: new Set(["checks"]),
      canManageSystem: true,
    });
    expect(shortcuts.map((s) => s.id)).toEqual(["check"]);
  });

  it("offers nothing to a caller who cannot manage the system", () => {
    expect(
      setupShortcuts({
        availableTabs: new Set(["checks", "slos", "dependencies"]),
        canManageSystem: false,
      }),
    ).toEqual([]);
  });
});

describe("setupText", () => {
  it("says there is no status only when the page shows none", () => {
    for (const status of [undefined, "nodata"] as const) {
      expect(setupText({ status, canManageSystem: false })).toContain("no status to show");
    }
    for (const status of ["down", "degraded", "maintenance", "up"] as const) {
      expect(setupText({ status, canManageSystem: true })).toBe(
        "This system has no health checks of its own yet. Start with one of these.",
      );
    }
  });
});
