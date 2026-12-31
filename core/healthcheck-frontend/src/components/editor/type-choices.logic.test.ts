import { describe, expect, it } from "bun:test";
import type { HealthCheckStrategyDto } from "@checkstack/healthcheck-common";
import { featuredChoices, groupedChoices, typeChoices } from "./type-choices.logic";

const strategies: HealthCheckStrategyDto[] = [
  {
    id: "healthcheck-http",
    displayName: "HTTP",
    icon: "Globe",
    category: "networking",
    categoryLabel: "Networking",
    connectionIsTheCheck: false,
    example: "a web address",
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
    connectionIsTheCheck: false,
    example: "a web address",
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

  it("groups a plugin's own category under the label it declared, after the known ones", () => {
    const custom: HealthCheckStrategyDto[] = [
      ...strategies,
      {
        id: "acme-mainframe",
        displayName: "Mainframe",
        category: "mainframe",
        categoryLabel: "Mainframes",
        connectionIsTheCheck: false,
        example: "a web address",
        categoryOrder: 50,
        configSchema: {},
      },
    ];
    const groups = groupedChoices({ choices: typeChoices({ strategies: custom }), query: "" });
    expect(groups.map((group) => group.label)).toEqual(["Networking", "Databases", "Mainframes"]);
  });

  it("lists a template under its own group when it has one (BC-54)", () => {
    const withPreset: HealthCheckStrategyDto[] = [
      {
        ...strategies[0]!,
        templates: [
          { id: "website", label: "Website or API", collectors: [] },
          { id: "queue", label: "RabbitMQ queue", category: "messaging", categoryLabel: "Messaging", categoryOrder: 6, collectors: [] },
        ],
      },
    ];
    const groups = groupedChoices({ choices: typeChoices({ strategies: withPreset }), query: "" });
    expect(groups.map((group) => [group.label, group.choices.map((choice) => choice.label)])).toEqual([
      ["Networking", ["Website or API"]],
      ["Messaging", ["RabbitMQ queue"]],
    ]);
  });

  it("does not offer a deprecated strategy for new checks, but keeps the edited one", () => {
    const withDeprecated: HealthCheckStrategyDto[] = [
      ...strategies,
      {
        id: "acme-legacy",
        displayName: "Legacy",
        category: "other",
        categoryLabel: "Other",
        connectionIsTheCheck: false,
        example: "a web address",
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
