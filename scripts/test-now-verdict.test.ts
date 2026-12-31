/**
 * Guard: "Test now" and a saved run never disagree about one check.
 *
 * A multi-step check whose step asks for 200 and got 409 was Down when saved
 * and "Passed" in the test panel, because the panel graded only the rules
 * somebody wrote and never the ones a check item derives from its own steps.
 *
 * For EVERY registered check item type the same answer goes through all four
 * places that name a verdict: the run executor, "Test now" on the server, "Test
 * now" on a satellite (and with it satellite ingest), and what the editor's
 * panel shows. A type that derives rules from its config must have a sample
 * here, or the test fails.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { AssertableFieldDto, Logger } from "../core/common/src/index.ts";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
  RegisteredCollector,
} from "../core/healthcheck-backend-api/src/index.ts";
import type { CollectorConfigEntry } from "../core/healthcheck-common/src/index.ts";
import {
  buildCoreCollectionHooks,
  completedRunResult,
} from "../core/healthcheck-backend/src/core-collection-hooks.ts";
import { gradeSatelliteResult } from "../core/healthcheck-backend/src/satellite-grading.ts";
import { runTestNow } from "../core/healthcheck-backend/src/test-now.ts";
import { runHealthCheckCollection } from "../core/healthcheck-execution/src/index.ts";
import { liveTestOutcome } from "../core/healthcheck-frontend/src/components/editor/live-test.logic.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

const ROOT = join(import.meta.dir, "..");
const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;

type Rules = NonNullable<CollectorConfigEntry["assertions"]>;
interface Sample {
  name: string;
  config: Record<string, unknown>;
  result: Record<string, unknown>;
  rules: Rules;
  /** The verdict a real run gives. */
  expected: "healthy" | "degraded" | "unhealthy";
}

const registered = new Map<string, RegisteredCollector>();

beforeAll(async () => {
  const captured = await captureRegistrations({ root: ROOT });
  for (const { pluginId, id, definition } of captured.definitions) {
    if (typeof definition !== "object" || definition === null) continue;
    if (!("execute" in definition) || !("resultContract" in definition) || !("supportedPlugins" in definition)) continue;
    registered.set(`${pluginId}.${id}`, {
      qualifiedId: `${pluginId}.${id}`,
      collector: definition,
      ownerPlugin: { pluginId },
    } as unknown as RegisteredCollector);
  }
}, 120_000);

const FLOW_CONFIG = {
  steps: [
    { id: "sign_in", type: "request", method: "POST", url: "https://shop.example/login" },
    {
      id: "check_out",
      type: "request",
      method: "POST",
      url: "https://shop.example/checkout",
      assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
    },
  ],
};

/** Answers for the types that derive rules from their own config. */
const DERIVED_SAMPLES: Record<string, Sample[]> = {
  "healthcheck-http.flow": [
    {
      name: "a step answers 409 although it asks for 200",
      config: FLOW_CONFIG,
      result: {
        success: false,
        "steps.sign_in.ok": true,
        "steps.sign_in.statusCode": 200,
        "steps.check_out.ok": false,
        "steps.check_out.statusCode": 409,
      },
      rules: [],
      expected: "unhealthy",
    },
    {
      name: "a step without checks answers 500",
      config: { steps: [FLOW_CONFIG.steps[0]] },
      result: { success: false, "steps.sign_in.ok": false, "steps.sign_in.statusCode": 500 },
      rules: [],
      expected: "unhealthy",
    },
    {
      name: "every step answers as asked",
      config: FLOW_CONFIG,
      result: {
        success: true,
        "steps.sign_in.ok": true,
        "steps.sign_in.statusCode": 200,
        "steps.check_out.ok": true,
        "steps.check_out.statusCode": 200,
      },
      rules: [],
      expected: "healthy",
    },
  ],
  "healthcheck-tls.certificate": [
    {
      name: "the certificate has fewer days left than the check needs",
      config: {},
      result: { valid: true, daysRemaining: 20, minDaysRemaining: 30 },
      rules: [],
      expected: "unhealthy",
    },
    {
      name: "the certificate has enough days left",
      config: {},
      result: { valid: true, daysRemaining: 60, minDaysRemaining: 30 },
      rules: [],
      expected: "healthy",
    },
  ],
};

function valueOf(field: AssertableFieldDto): unknown {
  if (field.kind === "boolean") return true;
  if (["number", "duration", "bytes", "percent"].includes(field.kind)) return 42;
  return "seen";
}

/** One answer per rule kind that every type can be graded on. */
function writtenSamples(collector: RegisteredCollector["collector"]): Sample[] {
  const field = collector.resultContract
    .toDto()
    .assertable.find(({ kind }) => ["boolean", "number", "duration", "bytes", "percent", "string"].includes(kind));
  if (!field) return [];
  const result = { [field.field]: valueOf(field) };
  const rule = { id: "r1", field: field.field, operator: "exists" as const };
  return [
    { name: "a rule holds", config: {}, result, rules: [rule], expected: "healthy" },
    { name: "a rule fails", config: {}, result, rules: [{ ...rule, operator: "notExists" }], expected: "unhealthy" },
    {
      name: "a rule that only degrades fails",
      config: {},
      result,
      rules: [{ ...rule, operator: "notExists", severity: "degraded" }],
      expected: "degraded",
    },
    {
      name: "a group fails",
      config: {},
      result,
      rules: [{ kind: "group", id: "g1", mode: "none", rules: [rule] }],
      expected: "unhealthy",
    },
  ];
}

/** Defaults decide a type that has no use without them (a push ping). */
function unruledSamples(collector: RegisteredCollector["collector"]): Sample[] {
  if (!collector.defaultRulesWhenUnruled) return [];
  return [{ name: "nothing the default rules ask for", config: {}, result: {}, rules: [], expected: "unhealthy" }];
}

const PANEL_WORD = { healthy: "passed", degraded: "degraded", unhealthy: "failed" } as const;

async function verdictsOf({ collectorId, sample }: { collectorId: string; sample: Sample }) {
  const real = registered.get(collectorId)!;
  // The real type, answering what the sample says.
  const collector = Object.assign(Object.create(real.collector), {
    config: { schema: real.collector.config.schema, parseStoredAssumingV1: async ({ rawData }: { rawData: unknown }) => rawData },
    execute: async () => ({ result: sample.result }),
  });
  const collectorRegistry = {
    getCollector: () => ({ ...real, collector }),
    getCollectors: () => [],
  } as unknown as CollectorRegistry;
  const strategy = {
    id: "x",
    config: { parseStoredAssumingV1: async () => ({ timeout: 5000 }) },
    createClient: async () => ({ client: { exec: async () => ({}) }, close: async () => {} }),
  } as unknown as NonNullable<ReturnType<HealthCheckRegistry["getStrategy"]>>;
  const entry: CollectorConfigEntry = {
    id: "item",
    collectorId,
    config: sample.config,
    assertions: sample.rules,
  };
  const run = completedRunResult({
    outcome: await runHealthCheckCollection({
      strategy,
      strategyConfig: { timeout: 5000 },
      collectors: [entry],
      runContext: {
        check: { id: "c", name: "c", intervalSeconds: 60 },
        system: { id: "s", name: "s", metadata: {} },
      },
      pluginId: "x",
      logger,
      timeoutMs: 5000,
      hooks: buildCoreCollectionHooks({
        configurationId: "c",
        collectorRegistry,
        logger,
        secretValues: new Set(),
      }),
    }),
  }).status;

  const answer = {
    status: "healthy" as const,
    latencyMs: 1,
    metadata: { connected: true, collectors: { item: { ...sample.result, _collectorId: collectorId } } },
  };
  const ingested = gradeSatelliteResult({
    status: "healthy",
    result: answer,
    entries: [entry],
    collectorRegistry,
    secretValues: new Set(),
  }).status;

  const deps = {
    registry: { getStrategy: () => strategy } as unknown as HealthCheckRegistry,
    collectorRegistry,
    logger,
    getOnlineSatelliteIds: async () => ["sat"],
    runOnSatellite: async () =>
      ({ type: "result", configId: "c", systemId: "", status: "healthy", latencyMs: 1, result: answer }) as never,
  };
  const draft = { strategyId: "x", config: {}, collectors: [entry] };
  const local = await runTestNow({ draft, deps });
  const satellite = await runTestNow({ draft: { ...draft, satelliteId: "sat" }, deps });

  const dto = real.collector.resultContract.toDto();
  const shown = (result: typeof local, tested: Rules | undefined) =>
    liveTestOutcome({
      result,
      items: [
        {
          entryId: "item",
          label: "Item",
          assertions: sample.rules,
          assertable: dto.assertable,
          ...(tested ? { tested } : {}),
          ...(real.collector.defaultRulesWhenUnruled ? { defaultRules: dto.defaults } : {}),
        },
      ],
    }).envelope.verdict;
  return {
    run,
    ingested,
    local: local.verdict,
    satellite: satellite.verdict,
    panel: shown(local, sample.rules),
    panelFromSatellite: shown(satellite, sample.rules),
    // The rules were written only after the test: graded on its sample.
    panelAfterEdit: shown(local, [{ id: "before", field: "gone", operator: "exists" }]),
  };
}

describe("a test and a saved run decide the same", () => {
  test("every type that derives rules from its settings has a sample", () => {
    const deriving = [...registered].filter(([, { collector }]) => collector.compileAssertions).map(([id]) => id);
    expect(deriving.toSorted()).toEqual(Object.keys(DERIVED_SAMPLES).toSorted());
    expect(registered.size).toBeGreaterThan(30);
  });

  test("the executor, the test, a satellite and the panel give one verdict", async () => {
    const problems: string[] = [];
    let compared = 0;
    for (const [collectorId, { collector }] of registered) {
      const samples = collector.compileAssertions
        ? DERIVED_SAMPLES[collectorId]!
        : [...writtenSamples(collector), ...unruledSamples(collector)];
      for (const sample of samples) {
        compared += 1;
        const got = await verdictsOf({ collectorId, sample });
        const word = PANEL_WORD[sample.expected];
        const want = {
          run: sample.expected,
          ingested: sample.expected,
          local: word,
          satellite: word,
          panel: word,
          panelFromSatellite: word,
          panelAfterEdit: word,
        };
        if (!Bun.deepEquals(got, want)) problems.push(`${collectorId}, ${sample.name}: ${JSON.stringify(got)}`);
      }
    }
    expect(problems).toEqual([]);
    expect(compared).toBeGreaterThan(100);
  }, 60_000);
});
