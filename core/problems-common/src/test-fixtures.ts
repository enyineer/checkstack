import { z } from "zod";
import {
  defineAccessRule,
  defineResource,
  isRuleGranted,
  UNRESTRICTED_READ_SCOPE,
  EMPTY_READ_SCOPE,
  type AccessRule,
  type ReadScope,
  type ResourceType, Versioned } from "@checkstack/common";
import { defineProblemKind } from "./kind";
import type { ProblemStoryInput } from "./story";
import type { ProblemGateFacts } from "./scope";

/**
 * Shared fixtures for the per-kind read tests: a "system" resource (stands in
 * for catalog.system), a health kind gated on it, an anomaly kind gated on the
 * anomaly rule AND the system, and an admin-only satellite kind. Exported so
 * the backend's SQL leak test runs the exact same matrix.
 */
const fakeCatalog = { pluginId: "fakecatalog" };
const fakeHealth = { pluginId: "fakehealth" };
const fakeAnomaly = { pluginId: "fakeanomaly" };
const fakeSatellite = { pluginId: "fakesatellite" };

export const fixtureSystemResource = defineResource({
  plugin: fakeCatalog,
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels: { read: { description: "Read systems" }, manage: { description: "Manage systems" } },
});
export const fixtureSystemType: ResourceType = fixtureSystemResource.type;
export const fixtureSystemRead: AccessRule = fixtureSystemResource.rules.read;

export const fixtureAnomalyRule = defineAccessRule({
  plugin: fakeAnomaly, label: "Anomaly feed", labelPlural: "Anomaly feeds",
  resource: "anomaly_feed",
  level: "read",
  description: "Read anomalies",
});

export const fixtureSatelliteRule = defineAccessRule({
  plugin: fakeSatellite, label: "Satellite", labelPlural: "Satellites",
  resource: "satellite",
  level: "read",
  description: "Read satellites",
});

const systemKey = z.object({ systemId: z.string(), environmentId: z.string().nullable() });

export const fixtureHealthKind = defineProblemKind({
  plugin: fakeHealth,
  id: "system-health",
  label: "Health check failing",
  description: "A system's health checks fail.",
  icon: "HeartPulse",
  key: new Versioned({ version: 1, schema: systemKey }),
  evidence: new Versioned({ version: 1, schema: z.object({ failingChecks: z.array(z.string()) }) }),
  gate: { by: "resource", resourceType: fixtureSystemType, rule: fixtureSystemRead },
  gateId: (key) => key.systemId,
  systemId: (key) => key.systemId,
  recovery: { defaultMs: 2 * 60_000 },
});

export const fixtureAnomalyKind = defineProblemKind({
  plugin: fakeAnomaly,
  id: "metric-anomaly",
  label: "Metric anomaly",
  description: "A metric left its normal range.",
  icon: "Activity",
  key: new Versioned({ version: 1, schema: systemKey.extend({ series: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({ value: z.number() }) }),
  gate: {
    all: [
      { by: "rule", rule: fixtureAnomalyRule },
      { by: "resource", resourceType: fixtureSystemType, rule: fixtureSystemRead },
    ],
  },
  gateId: (key) => key.systemId,
  systemId: (key) => key.systemId,
  recovery: { defaultMs: 10 * 60_000 },
});

export const fixtureSatelliteKind = defineProblemKind({
  plugin: fakeSatellite,
  id: "disconnected",
  label: "Satellite disconnected",
  description: "A satellite stopped sending heartbeats.",
  icon: "SatelliteDish",
  key: new Versioned({ version: 1, schema: z.object({ satelliteId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({ lastSeenAt: z.string() }) }),
  gate: { by: "rule", rule: fixtureSatelliteRule },
  gateId: (key) => key.satelliteId,
  recovery: { defaultMs: 2 * 60_000 },
  defaultFollowers: "gate-rule-holders",
});

/** A caller of the leak matrix. */
export interface FixtureCaller {
  name: string;
  isService?: boolean;
  rules: AccessRule[];
  /** System ids reachable through team grants. */
  teamSystemIds?: string[];
}

/** The scope `resolveReadScope` would return for a fixture caller. */
export function fixtureScopeOf({ caller }: { caller: FixtureCaller }): ReadScope {
  const granted = caller.rules.map((r) => r.qualifiedId);
  if (isRuleGranted({ granted, rule: fixtureSystemRead })) return UNRESTRICTED_READ_SCOPE;
  if (caller.teamSystemIds && caller.teamSystemIds.length > 0) {
    return { kind: "ids", ids: caller.teamSystemIds };
  }
  return EMPTY_READ_SCOPE;
}

/** @public A test of a problem kind builds what the gate knows about a caller with it. */
export function fixtureFacts({ caller }: { caller: FixtureCaller }): ProblemGateFacts {
  const granted = caller.rules.map((r) => r.qualifiedId);
  return {
    isService: caller.isService === true,
    hasRule: (rule) => isRuleGranted({ granted, rule: rule.qualifiedId }),
    scopeOf: (type) =>
      type === fixtureSystemType ? fixtureScopeOf({ caller }) : EMPTY_READ_SCOPE,
  };
}

/** The callers of the exact leak test (problems-v3 section 3). */
export const LEAK_MATRIX_SYSTEM = "system-s";
export const leakMatrixCallers: Array<{ caller: FixtureCaller; expected: string[] }> = [
  {
    caller: { name: "system reader without the anomaly rule", rules: [fixtureSystemRead] },
    expected: [fixtureHealthKind.id],
  },
  {
    caller: { name: "system reader with the anomaly rule", rules: [fixtureSystemRead, fixtureAnomalyRule] },
    expected: [fixtureHealthKind.id, fixtureAnomalyKind.id],
  },
  {
    caller: {
      name: "team-only member granted S, with the anomaly rule",
      rules: [fixtureAnomalyRule],
      teamSystemIds: [LEAK_MATRIX_SYSTEM],
    },
    expected: [fixtureHealthKind.id, fixtureAnomalyKind.id],
  },
  { caller: { name: "neither", rules: [] }, expected: [] },
  {
    caller: { name: "service principal", isService: true, rules: [] },
    expected: [fixtureHealthKind.id, fixtureAnomalyKind.id],
  },
];

/** The smallest valid story, for tests that report a `bad` condition (a story is required there). */
export function fixtureStory({ headline = "Something is failing" }: { headline?: string } = {}): ProblemStoryInput {
  return {
    headline: { key: "fixture.headline", default: headline },
    findings: [],
    links: [],
  };
}

/** `{ condition, story }` for a report whose condition is a variable: `bad` carries the required story. */
export function fixtureCondition(condition: "bad" | "clear") {
  return condition === "bad"
    ? { condition: "bad" as const, story: fixtureStory() }
    : { condition: "clear" as const };
}
