/**
 * Test harness for outcome triggers: a fake "health" entity store, a health
 * outcome over it, the sample catalog providers, a compiled trigger registry
 * and `DispatchDeps` with the outcome runtime wired. Not used at runtime.
 */
import { z } from "zod";
import {
  SYSTEM_ACTOR,
  testPluginMetadata,
  Versioned,
} from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  type EntityChanged,
} from "@checkstack/automation-common";
import { entityKind } from "@checkstack/common";

import { createActionRegistry } from "../action-registry";
import { createTriggerRegistry } from "../trigger-registry";
import { createChangeDeriverRegistry } from "../entity/change-derivers";
import { createOutcomeRegistry } from "../outcomes/outcome-registry";
import { compileOutcomes } from "../outcomes/outcome-compiler";
import {
  fakeReader,
  lookupOf,
  sampleCatalog,
} from "../outcomes/fake-target-providers";
import type {
  OutcomeEntityState,
  OutcomeSpec,
  StateOutcomeSpec,
} from "@checkstack/automation-backend-api";
import type { AutomationStore } from "../automation-store";
import { createInMemoryLatchStore } from "./latch-store";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import type { LoadedAutomation } from "./types";

const noop = () => {};
const logger = { debug: noop, info: noop, warn: noop, error: noop } as never;

export const HEALTH_OUTCOME_ID = "healthcheck.system_becomes_unhealthy";

export interface HealthState extends Record<string, unknown> {
  systemId: string;
  environmentId?: string;
  status: string;
}

/** Entity id: `s1` (rollup) or `s1::e_prod` (environment slice). */
export function healthId(systemId: string, environmentId?: string): string {
  return environmentId ? `${systemId}::${environmentId}` : systemId;
}

export function healthOutcome(): StateOutcomeSpec<
  HealthState,
  { includeDegraded: boolean }
> & { states: Map<string, HealthState> } {
  const states = new Map<string, HealthState>();
  return {
    states,
    id: "system_becomes_unhealthy",
    shape: "state",
    domain: "health",
    label: "System goes down",
    conditionLabel: "System is down",
    entityKind: entityKind("health"),
    targetDimensions: ["systems", "groups", "environments", "teams"],
    params: new Versioned({
      version: 1,
      schema: z.object({
        includeDegraded: z
          .boolean()
          .default(false)
          .describe("Also count degraded as unhealthy."),
      }),
    }),
    holds: ({ state, params }) =>
      state.status === "unhealthy" ||
      (params.includeDegraded && state.status === "degraded"),
    anchor: ({ state }) => ({
      systemIds: [state.systemId],
      environmentId: state.environmentId,
    }),
    instancesFor: async ({ systemIds, environmentIds, excludeEnvironmentIds }) =>
      [...states.entries()]
        .filter(([, s]) => systemIds.includes(s.systemId))
        .filter(([, s]) =>
          environmentIds
            ? s.environmentId !== undefined && environmentIds.includes(s.environmentId)
            : s.environmentId === undefined,
        )
        .filter(
          ([, s]) =>
            s.environmentId === undefined ||
            !(excludeEnvironmentIds ?? []).includes(s.environmentId),
        )
        .map(([id]) => id),
    latestInstanceFor: async ({ systemId, environmentId }) => {
      const id = healthId(systemId, environmentId);
      return states.has(id) ? id : undefined;
    },
  };
}

/** A change of a health instance from `prevStatus` to `nextStatus`. */
export function healthChange({
  systemId,
  environmentId,
  prevStatus,
  nextStatus,
}: {
  systemId: string;
  environmentId?: string;
  prevStatus: string | null;
  nextStatus: string | null;
}): EntityChanged {
  const state = (status: string): HealthState => ({
    systemId,
    ...(environmentId ? { environmentId } : {}),
    status,
  });
  return {
    kind: "health",
    id: healthId(systemId, environmentId),
    prev: prevStatus === null ? null : state(prevStatus),
    next: nextStatus === null ? null : state(nextStatus),
    delta: nextStatus === null ? {} : { status: nextStatus },
    changedFields: ["status"],
    actor: SYSTEM_ACTOR,
    occurredAt: new Date().toISOString(),
    changeId: crypto.randomUUID(),
  };
}

export function outcomeAutomation({
  id = "auto-1",
  trigger,
  runAs = "app-1",
}: {
  id?: string;
  trigger: Record<string, unknown>;
  runAs?: string | null;
}): LoadedAutomation {
  const definition = AutomationDefinitionSchema.parse({
    name: "Outcome",
    triggers: [{ event: HEALTH_OUTCOME_ID, ...trigger }],
    conditions: [],
    actions: [
      {
        action: "test.record",
        config: { value: "{{ trigger.payload.entity.id }}" },
      },
    ],
    mode: "parallel",
    max_runs: 100,
  });
  return { id, name: "Outcome", status: "enabled", definition, runAs };
}

export function storeOf(automations: LoadedAutomation[]): AutomationStore {
  const byId = new Map(automations.map((a) => [a.id, a]));
  return {
    create: async () => {
      throw new Error("not in tests");
    },
    update: async () => {
      throw new Error("not in tests");
    },
    delete: async () => {},
    toggle: async () => {
      throw new Error("not in tests");
    },
    getById: async (id) => {
      const a = byId.get(id);
      return a
        ? {
            id: a.id,
            name: a.name,
            description: undefined,
            status: a.status,
            definition: a.definition,
            runAs: a.runAs,
            managedBy: undefined,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : undefined;
    },
    list: async () => ({ items: [], total: 0 }),
    listGroups: async () => [],
    findEnabledByTriggerEvent: async (eventId) =>
      automations.filter(
        (a) =>
          a.status === "enabled" &&
          a.definition.triggers.some((t) => t.event === eventId),
      ),
    listEnabled: async () => automations.filter((a) => a.status === "enabled"),
  };
}

/**
 * Everything an outcome dispatch test needs. `readable` limits what the
 * run-as reader may see (absent = everything).
 */
export function makeOutcomeHarness({
  readable,
  serializeLatch = true,
  others = [],
}: {
  readable?: ReadonlySet<string>;
  serializeLatch?: boolean;
  /** Outcomes of other plugins, each over its own entity kind and instances. */
  others?: ReadonlyArray<{
    pluginId: string;
    outcome: OutcomeSpec;
    states: Record<string, OutcomeEntityState>;
  }>;
} = {}) {
  const outcome = healthOutcome();
  const outcomeRegistry = createOutcomeRegistry();
  outcomeRegistry.register(outcome, testPluginMetadata({ pluginId: "healthcheck" }));
  for (const other of others) {
    outcomeRegistry.register(
      other.outcome,
      testPluginMetadata({ pluginId: other.pluginId }),
    );
  }
  const triggers = createTriggerRegistry();
  const changeDerivers = createChangeDeriverRegistry();
  compileOutcomes({
    outcomes: outcomeRegistry.getOutcomes(),
    triggerRegistry: triggers,
    changeDerivers,
    logger,
  });
  const actions = createActionRegistry();
  const recorder = makeRecordingAction();
  actions.register(recorder.definition, testPlugin);
  const reads: string[][] = [];
  const harness = makeDispatchDeps({
    actions,
    triggers,
    entityResolverFor: (kind) =>
      kind === "health"
        ? async (ids) => {
            reads.push([...ids]);
            const out: Record<string, Record<string, unknown>> = {};
            for (const id of ids) {
              const state = outcome.states.get(id);
              if (state) out[id] = state;
            }
            return out;
          }
        : others.some((other) => other.outcome.entityKind === kind)
          ? async (ids) =>
              Object.fromEntries(
                others
                  .filter((other) => other.outcome.entityKind === kind)
                  .flatMap((other) => Object.entries(other.states))
                  .filter(([id]) => ids.includes(id)),
              )
          : undefined,
  });
  const catalog = sampleCatalog({ readable });
  const latchStore = createInMemoryLatchStore();
  const chains = new Map<string, Promise<unknown>>();
  harness.deps.outcomes = {
    outcomes: outcomeRegistry,
    targets: lookupOf(Object.values(catalog)),
    readerForApplication: async () => fakeReader,
    latchStore,
    withLatchLock: serializeLatch
      ? <T>(key: string, fn: () => Promise<T>) => {
          const prior = chains.get(key) ?? Promise.resolve();
          const next = prior.then(() => fn());
          chains.set(
            key,
            next.then(
              () => {},
              () => {},
            ),
          );
          return next;
        }
      : undefined,
  };
  /** Set an instance's current state (what the durable `read` returns). */
  const setState = (
    systemId: string,
    status: string,
    environmentId?: string,
  ) => {
    outcome.states.set(healthId(systemId, environmentId), {
      systemId,
      ...(environmentId ? { environmentId } : {}),
      status,
    });
  };
  return {
    ...harness,
    outcome,
    outcomeRegistry,
    triggers,
    changeDerivers,
    recorder,
    latchStore,
    reads,
    setState,
  };
}
