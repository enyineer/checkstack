import { describe, expect, test } from "bun:test";
import { matchRoutes } from "react-router";
import { automationRoutes } from "@checkstack/automation-common";
import {
  automationsForSystemHref,
  isAutomationTab,
  resolveAutomationTab,
  systemFilterFromSearch,
  systemFilterLabelFromSearch,
  visibleAutomationTabs,
  withoutSystemFilter,
} from "./automations-index.logic";

describe("visibleAutomationTabs", () => {
  test("shows every tab to a global reader who may create", () => {
    expect(
      visibleAutomationTabs({ canReadAllRuns: true, canCreate: true }),
    ).toEqual(["automations", "runs", "templates", "playground"]);
  });

  test("hides Runs from team-scoped callers and Templates from non-creators", () => {
    expect(
      visibleAutomationTabs({ canReadAllRuns: false, canCreate: false }),
    ).toEqual(["automations", "playground"]);
  });
});

describe("resolveAutomationTab", () => {
  test("keeps a visible route tab and falls back to Automations", () => {
    expect(
      resolveAutomationTab({ routeTab: "runs", visible: ["automations", "runs"] }),
    ).toBe("runs");
    expect(
      resolveAutomationTab({ routeTab: "templates", visible: ["automations"] }),
    ).toBe("automations");
  });
});

test("isAutomationTab narrows tab ids", () => {
  expect(isAutomationTab("runs")).toBe(true);
  expect(isAutomationTab("nope")).toBe(false);
});

describe("system filter", () => {
  test("reads ?system= and the ?systemId= alias, preferring the canonical one", () => {
    expect(
      systemFilterFromSearch({ searchParams: new URLSearchParams("system=s1") }),
    ).toBe("s1");
    expect(
      systemFilterFromSearch({ searchParams: new URLSearchParams("systemId=s2") }),
    ).toBe("s2");
    expect(
      systemFilterFromSearch({
        searchParams: new URLSearchParams("systemId=s2&system=s1"),
      }),
    ).toBe("s1");
    expect(
      systemFilterFromSearch({ searchParams: new URLSearchParams("system=") }),
    ).toBeUndefined();
    expect(
      systemFilterFromSearch({ searchParams: new URLSearchParams("status=enabled") }),
    ).toBeUndefined();
  });

  test("clearing drops both spellings and keeps the rest", () => {
    const next = withoutSystemFilter({
      searchParams: new URLSearchParams("system=s1&systemId=s1&status=enabled"),
    });
    expect(next.toString()).toBe("status=enabled");
  });

  test("builds the narrowed list link", () => {
    expect(
      automationsForSystemHref({ listPath: "/automations", systemId: "a b" }),
    ).toBe("/automations?system=a+b");
  });

  test("carries the system name for the filter chip", () => {
    const href = automationsForSystemHref({
      listPath: "/automations",
      systemId: "s1",
      systemName: "Checkout API",
    });
    expect(href).toBe("/automations?system=s1&systemName=Checkout+API");
    const searchParams = new URLSearchParams(href.split("?")[1]);
    expect(systemFilterLabelFromSearch({ searchParams, systemId: "s1" })).toBe(
      "Checkout API",
    );
    expect(
      withoutSystemFilter({ searchParams }).toString(),
    ).toBe("");
  });

  test("falls back to the id without a name", () => {
    expect(
      systemFilterLabelFromSearch({
        searchParams: new URLSearchParams("system=s1"),
        systemId: "s1",
      }),
    ).toBe("s1");
  });
});

describe("route order", () => {
  // The tab routes are static segments next to `/:automationId`; the router
  // must rank them above the param route, or `/automations/runs` would open
  // an automation with id "runs".
  const routes = Object.values(automationRoutes.routes).map((route) => ({
    id: route.id,
    path: route.fullPath,
  }));
  const matchId = (pathname: string) =>
    matchRoutes(routes, pathname)?.at(-1)?.route.id;

  test("static tab routes win over the automation id route", () => {
    expect(matchId("/automations/runs")).toBe("automation.allRuns");
    expect(matchId("/automations/templates")).toBe("automation.create");
    expect(matchId("/automations/playground")).toBe("automation.playground");
    expect(matchId("/automations/new/blank")).toBe("automation.createBlank");
  });

  test("ids still resolve to the automation and its runs", () => {
    expect(matchId("/automations/a1")).toBe("automation.edit");
    expect(matchId("/automations/a1/runs")).toBe("automation.runs");
    expect(matchId("/automations/a1/runs/r1")).toBe("automation.runDetail");
    expect(matchId("/automations")).toBe("automation.list");
  });
});
