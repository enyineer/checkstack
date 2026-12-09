import { describe, expect, it } from "bun:test";
import type { EndpointSummary } from "@checkstack/api-docs-common";
import {
  DEFAULT_FILTERS,
  filterEndpoints,
  groupByPlugin,
  parseEndpointId,
} from "./filter.logic";

const make = (over: Partial<EndpointSummary>): EndpointSummary => ({
  id: "a.b",
  plugin: "a",
  pluginTitle: "A",
  procedure: "b",
  version: 1,
  method: "GET",
  path: "/rest/a/v1/b",
  summary: "Does b",
  effect: "read",
  userType: "authenticated",
  externallyAccessible: true,
  accessRules: [],
  gate: { kind: "none" },
  ...over,
});

const endpoints = [
  make({ id: "catalog.listSystems", plugin: "catalog", pluginTitle: "Catalog", procedure: "listSystems", summary: "List the systems" }),
  make({ id: "incident.create", plugin: "incident", pluginTitle: "Incidents", procedure: "create", method: "POST", effect: "mutate", summary: "Open an incident" }),
  make({ id: "tips.dismiss", plugin: "tips", pluginTitle: "Tips", procedure: "dismiss", method: "POST", effect: "mutate", userType: "user", externallyAccessible: false, summary: "Dismiss a tip" }),
  make({ id: "auth.old", plugin: "auth", pluginTitle: "Authentication", procedure: "old", summary: "Old thing", deprecated: { since: "1.0.0" } }),
];
const none = (_endpoint: EndpointSummary): undefined => undefined;
const ids = (filters: Partial<typeof DEFAULT_FILTERS>, availabilityOf: Parameters<typeof filterEndpoints>[0]["availabilityOf"] = none) =>
  filterEndpoints({ endpoints, filters: { ...DEFAULT_FILTERS, ...filters }, availabilityOf }).map((e) => e.id);

describe("filterEndpoints", () => {
  it("defaults to what an application key can call", () => {
    expect(ids({})).not.toContain("tips.dismiss");
    expect(ids({ audience: "all" })).toContain("tips.dismiss");
  });
  it("filters by effect, plugin, deprecation and query", () => {
    expect(ids({ effect: "write" })).toEqual(["incident.create"]);
    expect(ids({ effect: "read" })).toEqual(["catalog.listSystems", "auth.old"]);
    expect(ids({ plugin: "incident" })).toEqual(["incident.create"]);
    expect(ids({ includeDeprecated: false })).not.toContain("auth.old");
    expect(ids({ query: "open incident" })).toEqual(["incident.create"]);
  });
  it("keeps a team-scoped caller's endpoints and drops unavailable ones in 'mine only'", () => {
    const verdict = (e: EndpointSummary) =>
      e.id === "incident.create"
        ? { available: true, via: "team-grant" as const, reason: "team" }
        : { available: false, reason: "no" };
    expect(ids({ mineOnly: true }, verdict)).toEqual(["incident.create"]);
    // while access is loading the filter does not blank the list
    expect(ids({ mineOnly: true })).toHaveLength(3);
  });
});

describe("groupByPlugin", () => {
  it("groups by plugin sorted by title", () => {
    expect(groupByPlugin({ endpoints }).map((g) => g.title)).toEqual(["Authentication", "Catalog", "Incidents", "Tips"]);
  });
});

describe("parseEndpointId", () => {
  it("splits at the first dot", () => {
    expect(parseEndpointId({ id: "script-packages.addPackage" })).toEqual({ plugin: "script-packages", procedure: "addPackage" });
    expect(parseEndpointId({ id: "nodot" })).toBeUndefined();
    expect(parseEndpointId({ id: ".x" })).toBeUndefined();
    expect(parseEndpointId({ id: null })).toBeUndefined();
  });
});
