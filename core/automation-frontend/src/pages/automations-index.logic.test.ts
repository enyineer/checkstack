import { describe, expect, test } from "bun:test";
import { matchRoutes } from "react-router";
import { automationContract, automationRoutes } from "@checkstack/automation-common";
import automationPlugin from "../index";
import {
  isAutomationTab,
  resolveAutomationTab,
  visibleAutomationTabs,
} from "./automations-index.logic";

describe("visibleAutomationTabs", () => {
  test("shows every tab to a global reader who may create", () => {
    expect(
      visibleAutomationTabs({ canReadAllRuns: true, canCreate: true }),
    ).toEqual(["automations", "runs", "templates", "playground"]);
  });

  test("hides Runs without access to runs and Templates from non-creators", () => {
    expect(
      visibleAutomationTabs({ canReadAllRuns: false, canCreate: false }),
    ).toEqual(["automations", "playground"]);
  });
});

test("the Runs tab opens a page with the same gate", () => {
  const route = automationPlugin.routes?.find(
    (entry) => entry.route.id === automationRoutes.routes.allRuns.id,
  );
  expect(route?.gate).toEqual({ procedure: automationContract.listRuns });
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
