import { describe, expect, it } from "bun:test";
import type { HealthCheckStrategyDto } from "@checkstack/healthcheck-common";
import { featuredChoices, groupedChoices, rovingChipIndex, typeChoices } from "./type-choices.logic";

const strategies: HealthCheckStrategyDto[] = [
  {
    id: "healthcheck-http",
    displayName: "HTTP",
    icon: "Globe",
    category: "networking",
    categoryLabel: "Networking",
    categoryOrder: 0,
    configSchema: {},
    templates: [
      { id: "website", label: "Website or API", featured: 1, collectors: [] },
      { id: "json", label: "JSON API", featured: 0, icon: "Braces", collectors: [] },
      { id: "raw", label: "Raw request", collectors: [] },
    ],
  },
  {
    id: "healthcheck-postgres",
    displayName: "PostgreSQL",
    category: "database",
    categoryLabel: "Databases",
    categoryOrder: 1,
    configSchema: {},
  },
];

describe("type choices", () => {
  it("offers one choice per template, or the strategy itself", () => {
    const choices = typeChoices({ strategies });
    expect(choices.map((choice) => choice.key)).toEqual([
      "healthcheck-http:website",
      "healthcheck-http:json",
      "healthcheck-http:raw",
      "healthcheck-postgres",
    ]);
    expect(choices[0]?.icon).toBe("Globe");
    expect(choices[1]?.icon).toBe("Braces");
  });

  it("orders the featured chips by their position", () => {
    expect(featuredChoices(typeChoices({ strategies })).map((choice) => choice.label)).toEqual([
      "JSON API",
      "Website or API",
    ]);
  });

  it("groups the catalog by category in category order and searches it", () => {
    const groups = groupedChoices({ choices: typeChoices({ strategies }), query: "" });
    expect(groups.map((group) => group.label)).toEqual(["Networking", "Databases"]);
    expect(groupedChoices({ choices: typeChoices({ strategies }), query: "postgres" })).toHaveLength(1);
    expect(groupedChoices({ choices: typeChoices({ strategies }), query: "nothing" })).toEqual([]);
  });
});

describe("rovingChipIndex", () => {
  it("moves with the arrows, wrapping, and jumps with Home / End", () => {
    expect(rovingChipIndex({ key: "ArrowRight", current: 0, count: 3 })).toBe(1);
    expect(rovingChipIndex({ key: "ArrowDown", current: 2, count: 3 })).toBe(0);
    expect(rovingChipIndex({ key: "ArrowLeft", current: 0, count: 3 })).toBe(2);
    expect(rovingChipIndex({ key: "Home", current: 2, count: 3 })).toBe(0);
    expect(rovingChipIndex({ key: "End", current: 0, count: 3 })).toBe(2);
  });
  it("ignores other keys and an empty group", () => {
    expect(rovingChipIndex({ key: "Enter", current: 0, count: 3 })).toBeUndefined();
    expect(rovingChipIndex({ key: "ArrowRight", current: 0, count: 0 })).toBeUndefined();
  });

  it("groups a plugin's own category under the label it declared, after the known ones", () => {
    const custom: HealthCheckStrategyDto[] = [
      ...strategies,
      {
        id: "acme-mainframe",
        displayName: "Mainframe",
        category: "mainframe",
        categoryLabel: "Mainframes",
        categoryOrder: 50,
        configSchema: {},
      },
    ];
    const groups = groupedChoices({ choices: typeChoices({ strategies: custom }), query: "" });
    expect(groups.map((group) => group.label)).toEqual(["Networking", "Databases", "Mainframes"]);
  });

  it("does not offer a deprecated strategy for new checks, but keeps the edited one", () => {
    const withDeprecated: HealthCheckStrategyDto[] = [
      ...strategies,
      {
        id: "acme-legacy",
        displayName: "Legacy",
        category: "other",
        categoryLabel: "Other",
        categoryOrder: 99,
        configSchema: {},
        deprecated: { reason: "Use HTTP instead." },
      },
    ];
    expect(typeChoices({ strategies: withDeprecated }).map((choice) => choice.strategyId)).not.toContain("acme-legacy");
    expect(
      typeChoices({ strategies: withDeprecated, keepStrategyId: "acme-legacy" }).map((choice) => choice.strategyId),
    ).toContain("acme-legacy");
  });
});
