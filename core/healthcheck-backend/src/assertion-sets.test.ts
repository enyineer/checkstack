import { describe, expect, it } from "bun:test";
import { createMockDb } from "@checkstack/test-utils-backend";
import {
  HealthCheckConfigurationSchema,
  type CreateHealthCheckConfiguration,
} from "@checkstack/healthcheck-common";
import { carryLegacyRules, collectAssertionSetIssues, configurationForApi } from "./assertion-sets";
import type { EntryWithAssertions } from "./ai/assertion-validation";
import { HealthCheckService } from "./service";

const collectorId = "healthcheck-http.request";
type Rules = NonNullable<EntryWithAssertions["assertions"]>;

const legacyRule: Rules[number] = {
  id: "m0123abc",
  field: "body",
  operator: "matches",
  value: "(a)\\1",
  legacyComparison: true,
};

/** The one rule of a write, after deciding whether it is a rule from before 1.0. */
function carried({ sent, stored = [legacyRule] }: { sent: Rules[number]; stored?: Rules }) {
  const [entry] = carryLegacyRules({
    collectors: [{ collectorId, assertions: [sent] }],
    stored: [{ collectorId, assertions: stored }],
  })!;
  return entry!.assertions![0]!;
}

describe("carryLegacyRules", () => {
  it("keeps the comparison of a rule the stored check holds", () => {
    expect(carried({ sent: legacyRule })).toEqual(legacyRule);
    // Only the expected value was edited.
    expect(carried({ sent: { ...legacyRule, value: "ok" } })).toHaveProperty("legacyComparison", true);
    // A manifest from before the upgrade.
    const { field, operator, value } = legacyRule as { field: string; operator: "matches"; value: string };
    expect(carried({ sent: { field, operator, value } })).toMatchObject({ id: "m0123abc", legacyComparison: true });
  });

  it("makes every other rule a new rule, also inside a group and on create", () => {
    const flagOf = (sent: Rules[number], stored?: Rules) => {
      const rule = carried({ sent, stored });
      return "legacyComparison" in rule ? rule.legacyComparison : undefined;
    };
    expect(flagOf(legacyRule, [])).toBeUndefined();
    expect(flagOf({ ...legacyRule, operator: "contains" })).toBeUndefined();
    expect(flagOf({ ...legacyRule, id: "other", value: "x" })).toBeUndefined();
    const group = carried({
      sent: { kind: "group", mode: "any", rules: [{ ...legacyRule, id: "g1", value: "x" }] },
    });
    expect(group).toHaveProperty("rules.0.legacyComparison", undefined);
    const [created] = carryLegacyRules({
      collectors: [{ collectorId, assertions: [legacyRule] }],
      stored: undefined,
    })!;
    expect(created!.assertions![0]).toHaveProperty("legacyComparison", undefined);
  });
});

describe("reading checks stored by 0.149", () => {
  /** A service whose database holds one check with these rules, and what an update writes. */
  function serviceWith(rules: unknown[]) {
    const written: Array<Record<string, unknown>> = [];
    const row = {
      id: "3f0b1a52-0d2b-4b61-9f0e-6f6a5f0b7c11",
      name: "Shop",
      strategyId: "healthcheck-http.http",
      config: {},
      collectors: [{ id: "one", collectorId, config: {}, assertions: rules }],
      intervalSeconds: 60,
      paused: false,
      assignmentDefaults: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const db = createMockDb();
    Object.assign(db, {
      select: () => ({ from: () => ({ where: () => Promise.resolve([row]) }) }),
      transaction: (run: (tx: unknown) => Promise<unknown>) => run(db),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          written.push(values);
          return { where: () => ({ returning: () => Promise.resolve([{ ...row, ...values }]) }) };
        },
      }),
    });
    const registry = { getStrategy: () => undefined, getCollector: () => undefined };
    return { id: row.id, written, service: new HealthCheckService(db as never, registry as never, registry as never) };
  }
  const added = { optional: false, severity: "unhealthy", expectedType: "any" };
  const longRules = [
    { ...added, id: "a", field: "body", operator: "equals", value: "x".repeat(2500), legacyComparison: true },
    { ...added, id: "b", field: "statusCode", operator: "equals", value: 200 },
  ];

  it("a save that leaves the returned rules alone keeps the full stored rules", async () => {
    const { id, written, service } = serviceWith(longRules);
    const { collectors } = HealthCheckConfigurationSchema.parse(await service.getConfigurationRedacted(id));
    await service.updateConfiguration(id, { name: "Shop 2", collectors });
    expect(written[0]).toMatchObject({ name: "Shop 2", collectors: [{ assertions: longRules }] });
  });

  it("a save that changes the rules and still holds a cut one is refused", async () => {
    const { id, written, service } = serviceWith(longRules);
    const { collectors } = HealthCheckConfigurationSchema.parse(await service.getConfigurationRedacted(id));
    const [entry] = collectors!;
    const [cut] = entry!.assertions!;
    const save = service.updateConfiguration(id, { collectors: [{ ...entry!, assertions: [cut!] }] });
    await expect(save).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("2,500 characters"),
    });
    expect(written).toEqual([]);
  });

  it("a Git manifest without item ids keeps them too", () => {
    const stored = [{ id: "one", collectorId, config: {}, assertions: longRules as Rules }];
    const incoming = [{ id: "collector-0", collectorId, config: {}, assertions: longRules as Rules }];
    const issuesOf = (collectors: typeof incoming) =>
      collectAssertionSetIssues({ collectors, stored, collectorRegistry: { getCollector: () => undefined } });
    expect(issuesOf(incoming)).toEqual([]);
    const answered = configurationForApi({ collectors: stored } as never).collectors!;
    expect(issuesOf([{ ...incoming[0]!, assertions: answered[0]!.assertions! }])).toEqual([]);
    expect(issuesOf([{ ...incoming[0]!, assertions: answered[0]!.assertions!.slice(0, 1) }])).toHaveLength(1);
  });

  it("one rule outside today's limits does not fail the list", async () => {
    const rules = [
      { ...added, id: "a", field: "body", operator: "equals", value: "x".repeat(2500), legacyComparison: true },
      { ...added, id: "b", field: "body", operator: "equals", value: { up: true }, legacyComparison: true },
      { ...added, id: "c", field: "statusCode", operator: "eq", value: 200 },
      { ...added, id: "d", field: "", operator: "isTrue" },
    ];
    const { service } = serviceWith(rules);
    const [full] = await service.getConfigurations();
    expect(full?.collectors?.[0]?.assertions?.[0]).toMatchObject({ value: "x".repeat(2500) });

    const [configuration] = await service.getConfigurationsRedacted();
    const answered = HealthCheckConfigurationSchema.parse(configuration);
    expect(answered.collectors?.[0]?.assertions).toMatchObject([
      { id: "a", value: "x".repeat(2000), unreadable: expect.stringContaining("2,500 characters") },
      { id: "b", value: "[object Object]" },
      { id: "c", field: "statusCode", unreadable: expect.stringContaining('"eq"') },
      { id: "d", unreadable: expect.stringContaining("no field") },
    ]);
  });
});

/** Both ways to store a check that does not exist yet. */
const creates = {
  createConfiguration: (service: HealthCheckService, configuration: CreateHealthCheckConfiguration) =>
    service.createConfiguration(configuration),
  createAndAssign: (service: HealthCheckService, configuration: CreateHealthCheckConfiguration) =>
    service.createAndAssign({ configuration, systemId: "shop" }),
};

describe.each(Object.entries(creates))("rules of a new check: %s", (_name, create) => {
  /** Create a check with these rules; answers the rules its row was inserted with. */
  async function storedRules(assertions: Rules) {
    const inserted: Array<Record<string, unknown>> = [];
    const db = createMockDb();
    Object.assign(db, {
      transaction: (run: (tx: unknown) => Promise<unknown>) => run(db),
      insert: () => ({
        values: (row: Record<string, unknown>) => {
          inserted.push(row);
          const now = new Date();
          const answered = [{ paused: false, ...row, createdAt: now, updatedAt: now }];
          return Object.assign(Promise.resolve(), { returning: () => Promise.resolve(answered) });
        },
      }),
    });
    const registry = { getStrategy: () => undefined, getCollector: () => undefined };
    const service = new HealthCheckService(db as never, registry as never, registry as never);
    const failure = await create(service, {
      name: "Shop",
      strategyId: "healthcheck-http.http",
      config: {},
      intervalSeconds: 60,
      collectors: [{ id: "one", collectorId, config: {}, assertions }],
    }).then(
      () => undefined,
      (error: unknown) => error,
    );
    if (failure) {
      expect(inserted).toEqual([]);
      throw failure;
    }
    return HealthCheckConfigurationSchema.shape.collectors.parse(inserted[0]?.collectors)?.[0]?.assertions;
  }

  const rule = { field: "body", operator: "equals", value: "ok" } as const;
  const refused: Array<[string, Rules]> = [
    ["a pattern only a rule from before 1.0 may use", [legacyRule]],
    ["an invalid pattern", [{ field: "body", operator: "matches", value: "([" }]],
    ["a value over the limit", [{ ...rule, value: "x".repeat(2001) }]],
    ["too many rules", Array.from({ length: 101 }, () => rule)],
    ["a rule marked unreadable", [{ ...rule, unreadable: "not a comparison" }]],
  ];
  it.each(refused)("refuses %s and stores nothing", async (_what, assertions) => {
    await expect(storedRules(assertions)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("stores a valid rule with an id, as a rule of today", async () => {
    const [stored] = (await storedRules([{ ...rule, legacyComparison: true }])) ?? [];
    expect(stored).toMatchObject({ ...rule, id: expect.stringMatching(/.+/) });
    expect(stored).not.toHaveProperty("legacyComparison", true);
  });
});
