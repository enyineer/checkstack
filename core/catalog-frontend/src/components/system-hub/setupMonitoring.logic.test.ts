import { describe, expect, it } from "bun:test";
import { setupShortcuts } from "./setupMonitoring.logic";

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
