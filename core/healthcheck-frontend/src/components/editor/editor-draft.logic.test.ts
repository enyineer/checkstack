import { describe, expect, it } from "bun:test";
import type {
  CollectorDto,
  HealthCheckConfiguration,
  HealthCheckStrategyDto,
} from "@checkstack/healthcheck-common";
import {
  applyType,
  deriveCheckName,
  describeRunCost,
  runCost,
  draftFromConfiguration,
  emptyDraft,
  persistedDraft,
  runsPerDay,
  withDerivedName,
  withEditedName,
} from "./editor-draft.logic";

const statusRule = { id: "status", field: "statusCode", operator: "equals" as const, value: 200, severity: "unhealthy" as const };

function collector(id: string, defaults: unknown[] = []): CollectorDto {
  return {
    id,
    displayName: id,
    configSchema: {},
    resultSchema: {},
    allowMultiple: false,
    result: { assertable: [], defaults },
  } as unknown as CollectorDto;
}

const http: HealthCheckStrategyDto = {
  id: "healthcheck-http",
  displayName: "HTTP",
  category: "networking",
  categoryLabel: "Networking",
  connectionIsTheCheck: false,
  example: "a web address",
  categoryOrder: 0,
  configSchema: {},
  templates: [
    {
      id: "website",
      label: "Website or API",
      featured: 1,
      config: { timeout: 5000 },
      collectors: [{ collectorId: "healthcheck-http.request", config: { method: "GET" } }],
    },
  ],
};
const tcp: HealthCheckStrategyDto = {
  id: "healthcheck-tcp",
  displayName: "Port",
  category: "networking",
  categoryLabel: "Networking",
  connectionIsTheCheck: false,
  example: "a web address",
  categoryOrder: 0,
  configSchema: {},
  templates: [{ id: "port", label: "Port", collectors: [{ collectorId: "healthcheck-tcp.connect" }] }],
};

let counter = 0;
const newId = () => `id-${++counter}`;

describe("applyType", () => {
  it("sets the strategy, template config and starter items with the collector's default rules", () => {
    counter = 0;
    const { draft, strategyChanged, removedItems } = applyType({
      draft: emptyDraft(),
      strategy: http,
      template: http.templates?.[0],
      collectorDefs: [collector("healthcheck-http.request", [statusRule])],
      newId,
    });
    expect(strategyChanged).toBe(true);
    expect(removedItems).toEqual([]);
    expect(draft.strategyId).toBe("healthcheck-http");
    expect(draft.templateId).toBe("website");
    expect(draft.strategyConfig).toEqual({ timeout: 5000 });
    expect(draft.collectors).toEqual([
      { id: "id-1", collectorId: "healthcheck-http.request", config: { method: "GET" }, assertions: [statusRule] },
    ]);
  });

  it("a template item that names its own rules seeds them instead of the collector defaults", () => {
    counter = 0;
    const rule = { id: "r1", field: "statusCode", operator: "equals" as const, value: 204, severity: "degraded" as const };
    const withRules: HealthCheckStrategyDto = {
      ...http,
      templates: [
        {
          id: "preset",
          label: "Preset",
          collectors: [{ collectorId: "healthcheck-http.request", config: { url: "/x" }, assertions: [rule] }],
        },
      ],
    };
    const { draft } = applyType({
      draft: emptyDraft(),
      strategy: withRules,
      template: withRules.templates?.[0],
      collectorDefs: [collector("healthcheck-http.request", [statusRule])],
      newId,
    });
    expect(draft.collectors[0]?.assertions).toEqual([rule]);
  });

  it("keeps compatible check items and reports the removed ones for Undo", () => {
    const start = {
      ...emptyDraft(),
      strategyId: "healthcheck-http",
      strategyConfig: { url: "https://x" },
      collectors: [
        { id: "a", collectorId: "shared.tls", config: { warnDays: 5 }, assertions: [] },
        { id: "b", collectorId: "healthcheck-http.request", config: {}, assertions: [] },
      ],
    };
    const { draft, removedItems, strategyChanged } = applyType({
      draft: start,
      strategy: tcp,
      template: tcp.templates?.[0],
      collectorDefs: [collector("shared.tls"), collector("healthcheck-tcp.connect")],
      newId,
    });
    expect(strategyChanged).toBe(true);
    expect(draft.strategyConfig).toEqual({});
    expect(draft.collectors.map((entry) => entry.collectorId)).toEqual(["shared.tls", "healthcheck-tcp.connect"]);
    expect(draft.collectors[0]?.config).toEqual({ warnDays: 5 });
    expect(removedItems.map((entry) => entry.id)).toEqual(["b"]);
  });

  it("keeps the strategy config when only the template of the same strategy changes", () => {
    const start = { ...emptyDraft(), strategyId: "healthcheck-http", strategyConfig: { url: "https://x" } };
    const { draft } = applyType({
      draft: start,
      strategy: http,
      template: http.templates?.[0],
      collectorDefs: [collector("healthcheck-http.request")],
      newId,
    });
    expect(draft.strategyConfig).toEqual({ url: "https://x", timeout: 5000 });
  });

  it("does not add a template item twice", () => {
    const start = {
      ...emptyDraft(),
      strategyId: "healthcheck-http",
      collectors: [{ id: "keep", collectorId: "healthcheck-http.request", config: {}, assertions: [] }],
    };
    const { draft } = applyType({
      draft: start,
      strategy: http,
      template: http.templates?.[0],
      collectorDefs: [collector("healthcheck-http.request")],
      newId,
    });
    expect(draft.collectors.map((entry) => entry.id)).toEqual(["keep"]);
  });
});

describe("draft seeding", () => {
  it("seeds an edit draft from a saved check", () => {
    const config = {
      id: "c1",
      name: "API",
      strategyId: "healthcheck-http",
      config: { url: "https://x" },
      intervalSeconds: 30,
      collectors: [],
      paused: false,
      assignmentDefaults: { includeLocal: false, satelliteIds: ["s1"] },
      createdAt: new Date(0),
      updatedAt: new Date(0),
    } satisfies HealthCheckConfiguration;
    const draft = draftFromConfiguration(config);
    expect(draft.nameEdited).toBe(true);
    expect(draft.assignmentDefaults).toEqual({ includeLocal: false, satelliteIds: ["s1"] });
    expect(persistedDraft(draft)).not.toHaveProperty("nameEdited");
  });

});

describe("deriveCheckName", () => {
  it("uses the URL host and path", () => {
    expect(deriveCheckName({ strategyConfig: { url: "https://api.example.com/health/" }, collectors: [] })).toBe(
      "api.example.com/health",
    );
    expect(deriveCheckName({ strategyConfig: { url: "https://example.com/" }, collectors: [] })).toBe("example.com");
  });

  it("uses host:port, then the check items' config", () => {
    expect(deriveCheckName({ strategyConfig: { host: "db-1", port: 5432 }, collectors: [] })).toBe("db-1:5432");
    expect(
      deriveCheckName({ strategyConfig: {}, collectors: [{ config: { url: "http://svc.local:8080/ping" } }] }),
    ).toBe("svc.local:8080/ping");
    expect(deriveCheckName({ strategyConfig: {}, collectors: [] })).toBeUndefined();
  });

  it("keeps a template URL readable", () => {
    expect(deriveCheckName({ strategyConfig: { url: "https://{{ system.metadata.host }}/x" }, collectors: [] })).toBe(
      "{{ system.metadata.host }}/x",
    );
  });

  it("follows the target until the user types a name", () => {
    const draft = { ...emptyDraft(), strategyConfig: { url: "https://a.io/x" } };
    expect(withDerivedName(draft).name).toBe("a.io/x");
    expect(withDerivedName({ ...draft, name: "Mine", nameEdited: true }).name).toBe("Mine");
  });
});

describe("run cost", () => {
  it("gives the one multiplied figure the save summary also shows", () => {
    expect(runCost({ intervalSeconds: 300, systems: [] })).toBeUndefined();
    expect(
      runCost({ intervalSeconds: 300, systems: [{ environmentSlices: 2, locations: 1 }] }),
    ).toEqual({ runsPerDay: 576, breakdown: "2 environments x 1 location" });
  });

  it("multiplies runs a day out over environments and locations", () => {
    expect(runsPerDay(60)).toBe(1440);
    expect(runsPerDay(0)).toBe(0);
    expect(describeRunCost({ intervalSeconds: 60, systems: [] })).toBe(
      "About 1,440 runs a day per environment and location.",
    );
    expect(
      describeRunCost({ intervalSeconds: 60, systems: [{ environmentSlices: 3, locations: 2 }] }),
    ).toBe("About 8,640 runs a day (3 environments x 2 locations).");
    expect(
      describeRunCost({
        intervalSeconds: 60,
        systems: [
          { environmentSlices: 1, locations: 1 },
          { environmentSlices: 2, locations: 2 },
        ],
      }),
    ).toBe("About 7,200 runs a day (across 2 systems).");
  });
});

describe("withEditedName", () => {
  it("clearing the name does not snap back to the derived name (typing after clearing must not append)", () => {
    const draft = withDerivedName({
      ...emptyDraft(),
      strategyId: "http",
      collectors: [{ id: "e1", collectorId: "c", config: { url: "https://a.io/x" } }],
    });
    expect(draft.name).toBe("a.io/x");
    const cleared = withDerivedName(withEditedName({ draft, name: "" }));
    expect(cleared.name).toBe("");
    const typed = withDerivedName(withEditedName({ draft: cleared, name: "M" }));
    expect(typed.name).toBe("M");
  });
});
