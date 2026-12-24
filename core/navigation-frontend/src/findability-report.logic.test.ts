import { describe, expect, it } from "bun:test";
import { IaNodes } from "@checkstack/common";
import {
  formatReachTime,
  routeLabel,
  type LabelledRoute,
} from "./findability-report.logic";

describe("routeLabel", () => {
  const routes: LabelledRoute[] = [
    { id: "a.ia", ia: {
        parent: IaNodes.settingsPlatform,
        label: "From IA",
        icon: "Compass",
      } },
    { id: "a.runDetail" },
  ];

  it("prefers the menu label, and never shows a raw id", () => {
    expect(routeLabel({ routeId: "a.ia", routes })).toBe("From IA");
    expect(routeLabel({ routeId: "a.runDetail", routes })).toBe("Run detail");
    expect(routeLabel({ routeId: "gone.plugin", routes })).toBe("Plugin (removed page)");
  });

  it("names Home and unmatched paths", () => {
    expect(routeLabel({ routeId: "home", routes })).toBe("Home");
    expect(routeLabel({ routeId: "", routes })).toBe("Unknown page");
  });
});

describe("formatReachTime", () => {
  it("picks a readable unit", () => {
    expect(formatReachTime(null)).toBe("-");
    expect(formatReachTime(850)).toBe("850 ms");
    expect(formatReachTime(12_400)).toBe("12 s");
    expect(formatReachTime(210_000)).toBe("3.5 min");
  });
});
