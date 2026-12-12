import { describe, expect, it } from "bun:test";
import { searchEndpointList } from "./search";

const endpoints = [
  { id: "catalog.listSystems", procedure: "listSystems", plugin: "catalog", pluginTitle: "Catalog", summary: "List the systems", path: "/rest/catalog/v1/listSystems" },
  { id: "incident.create", procedure: "create", plugin: "incident", pluginTitle: "Incidents", summary: "Open a new incident", path: "/rest/incident/v1/create" },
  { id: "incident.resolve", procedure: "resolve", plugin: "incident", pluginTitle: "Incidents", summary: "Resolve an incident", path: "/rest/incident/v1/resolve" },
];

const ids = (query: string) => searchEndpointList({ endpoints, query }).map((e) => e.id);

describe("searchEndpointList", () => {
  it("returns everything for an empty query", () => {
    expect(ids("")).toHaveLength(3);
  });
  it("requires every word to match and ranks name hits first", () => {
    expect(ids("incident create")[0]).toBe("incident.create");
    expect(ids("incident create")).not.toContain("catalog.listSystems");
  });
  it("matches camelCase names by their words and prefixes", () => {
    expect(ids("list sys")).toEqual(["catalog.listSystems"]);
  });
  it("matches summaries", () => {
    expect(ids("open")).toEqual(["incident.create"]);
  });
  it("returns nothing for no match", () => {
    expect(ids("zzz")).toEqual([]);
  });
});
