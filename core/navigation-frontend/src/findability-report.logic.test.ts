import { describe, expect, it } from "bun:test";
import { IaNodes } from "@checkstack/common";
import { formatReachTime, routeLabel } from "./findability-report.logic";

describe("routeLabel", () => {
  const routes = [
    { id: "a.titled", title: "Titled page" },
    { id: "a.ia", ia: { parent: IaNodes.settingsPlatform, label: "From IA" } },
    { id: "a.bare" },
  ];

  it("prefers the title, then the IA label, then the id", () => {
    expect(routeLabel({ routeId: "a.titled", routes })).toBe("Titled page");
    expect(routeLabel({ routeId: "a.ia", routes })).toBe("From IA");
    expect(routeLabel({ routeId: "a.bare", routes })).toBe("a.bare");
    expect(routeLabel({ routeId: "gone.plugin", routes })).toBe("gone.plugin");
  });

  it("names Home and unmatched paths", () => {
    expect(routeLabel({ routeId: "home", routes })).toBe("Home");
    expect(routeLabel({ routeId: "", routes })).toBe("No matching page");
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
