import { testPluginMetadata } from "../core/common/src/plugin-metadata.ts";
/**
 * END-TO-END SCENARIOS for the automation templates built on outcome
 * triggers and conditions.
 *
 * Each template's OWN definition (placeholders filled as an operator would)
 * runs through the REAL engine: Stage-1 routing (`routeEntityChange`, the
 * compiled outcome derivers), Stage-2 dispatch (`handleDispatchJob`, the
 * outcome gate, filter, window, dwell, conditions, concurrency) and the run
 * engine. The outcomes are the REAL specs the plugins register, over an
 * in-memory world; the change payloads come from the plugins' real
 * `toPayload` mappers. Only the actions are stand-ins (same qualified ids)
 * that record what they were asked to do.
 *
 * For every template: one scenario it must act on, and the near misses it
 * must ignore (another system, a system in maintenance, no edge, ...).
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  resolveText,
  SYSTEM_ACTOR,
  Versioned,
} from "../core/common/src/index.ts";
import {
  AutomationDefinitionSchema,
  type AutomationTemplateInput,
  type EntityChanged,
} from "../core/automation-common/src/index.ts";

import { createActionRegistry } from "../core/automation-backend/src/action-registry.ts";
import { createArtifactTypeRegistry } from "../core/automation-backend/src/artifact-type-registry.ts";
import {
  defineArtifactType,
  defineAction,
  type DefinedAction,
  type ArtifactTypeDefinition,
} from "../core/automation-backend-api/src/action-types.ts";
import type { AutomationStore } from "../core/automation-backend/src/automation-store.ts";
import { createTriggerRegistry } from "../core/automation-backend/src/trigger-registry.ts";
import { createChangeDeriverRegistry } from "../core/automation-backend/src/entity/change-derivers.ts";
import { toTriggerDefinition } from "../core/automation-backend-api/src/entity/entity-triggers.ts";
import { entityChangeRegistration } from "../core/automation-backend/src/entity/entity-change-registration.ts";
import { createOutcomeRegistry } from "../core/automation-backend/src/outcomes/outcome-registry.ts";
import { compileOutcomes } from "../core/automation-backend/src/outcomes/outcome-compiler.ts";
import {
  createFakeProvider,
  fakeReader,
  lookupOf,
} from "../core/automation-backend/src/outcomes/fake-target-providers.ts";
import { collectOutcomeSpecs } from "../core/automation-backend/src/template-harness.ts";
import { routeEntityChange } from "../core/automation-backend/src/dispatch/stage1-router.ts";
import { handleDispatchJob } from "../core/automation-backend/src/dispatch/stage2-dispatch.ts";
import { fireDwell } from "../core/automation-backend/src/dispatch/dwell.ts";
import { startRunRespectingMode } from "../core/automation-backend/src/dispatch/trigger-subscriber.ts";
import { createInMemoryLatchStore } from "../core/automation-backend/src/dispatch/latch-store.ts";
import { makeDispatchDeps } from "../core/automation-backend/src/dispatch/test-fixtures.ts";
import type { LoadedAutomation } from "../core/automation-backend/src/dispatch/types.ts";
import type { AutomationHealthState } from "../core/automation-backend-api/src/health-state.ts";

import { registerHealthOutcomes } from "../core/healthcheck-backend/src/automation-outcomes.ts";
import {
  healthChangeToPayload,
  healthEntity,
} from "../core/healthcheck-backend/src/health-entity.ts";
import { registerIncidentOutcomes } from "../core/incident-backend/src/automation-outcomes.ts";
import {
  incidentChangeToPayload,
  incidentEntity,
} from "../core/incident-backend/src/incident-entity.ts";
import { registerMaintenanceOutcomes } from "../core/maintenance-backend/src/automation-outcomes.ts";
import {
  maintenanceChangeToPayload,
  maintenanceEntity,
} from "../core/maintenance-backend/src/entity.ts";
import { maintenanceTriggers } from "../core/maintenance-backend/src/automations.ts";
import { registerSloOutcomes } from "../core/slo-backend/src/automation-outcomes.ts";

import {
  openIncidentOnFlapping,
  openIncidentOnSustainedOutage,
} from "../core/incident-backend/src/automation-templates.ts";
import {
  aiSeverityEscalation,
  recheckAfterMaintenanceOrIncident,
} from "../core/healthcheck-backend/src/automation-templates.ts";
import { extendMaintenanceToDependentSystem } from "../core/maintenance-backend/src/automation-templates.ts";
import { recordLastIncidentOnSystems } from "../core/catalog-backend/src/automation-templates.ts";
import { warnOnLowErrorBudget } from "../core/slo-backend/src/automation-templates.ts";
import {
  aiTriageFileJiraBug,
  jiraCommentTransitionOnRecovery,
} from "../plugins/integration-jira-backend/src/automation-templates.ts";
import { mirrorJiraIssuesAsIncidents } from "../plugins/integration-jira-backend/src/lifecycle/template.ts";
import { incidentArtifactType } from "../core/incident-backend/src/automations.ts";
import { closeArtifactsForChange, lifecycleTypesByKind } from "../core/automation-backend/src/artifact-lifecycle.ts";
import { dispatchTrigger } from "../core/automation-backend/src/dispatch/engine.ts";

// ─── The catalog ────────────────────────────────────────────────────────

/** Group `g_pay` holds `s_api` and `s_db`; `s_other` is outside it. */
const GROUP = "g_pay";
const API = "s_api";
const DB = "s_db";
const OTHER = "s_other";
const UPSTREAM = "s_up";
const DEPENDENT = "s_dep";
const ALL_SYSTEMS = [API, DB, OTHER, UPSTREAM, DEPENDENT];

/** How an operator fills the templates' placeholders in these scenarios. */
const FILLED: Record<string, string> = {
  REPLACE_GROUP: GROUP,
  REPLACE_SYSTEM: API,
  REPLACE_UPSTREAM_SYSTEM: UPSTREAM,
  REPLACE_DEPENDENT_SYSTEM: DEPENDENT,
  REPLACE_HEALTH_CHECK: "check-1",
  REPLACE_USER: "user-1",
  REPLACE_AI_CONNECTION: "ai-1",
  REPLACE_JIRA_CONNECTION: "jira-1",
  REPLACE_PROJECT: "OPS",
  REPLACE_ISSUE_TYPE: "10001",
  REPLACE_TRANSITION: "31",
};

function catalogProviders() {
  const systems = createFakeProvider({
    dimension: "systems",
    data: {
      entries: Object.fromEntries(
        ALL_SYSTEMS.map((id) => [id, { name: `System ${id}`, systems: [id] }]),
      ),
    },
  });
  const groups = createFakeProvider({
    dimension: "groups",
    data: { entries: { [GROUP]: { name: "Payments", systems: [API, DB] } } },
  });
  return [systems, groups];
}

// ─── The world (durable entity state the outcomes read) ─────────────────

type State = Record<string, unknown>;

interface Instance {
  state: State;
  /** When `status` last changed (the outcomes' `heldSince`). */
  since: Date;
}

function createWorld() {
  const kinds = new Map<string, Map<string, Instance>>();
  const of = (kind: string) => {
    const existing = kinds.get(kind);
    if (existing) return existing;
    const created = new Map<string, Instance>();
    kinds.set(kind, created);
    return created;
  };
  const statesOf = (kind: string) =>
    [...of(kind).entries()].map(([id, instance]) => ({ id, ...instance }));
  const systemsOf = (state: State): string[] =>
    Array.isArray(state.systemIds) ? state.systemIds.map(String) : [];

  /** Maintenance windows currently in progress on a system. */
  const inMaintenance = (systemId: string) =>
    statesOf("maintenance").some(
      ({ state }) =>
        state.status === "in_progress" && systemsOf(state).includes(systemId),
    );

  return {
    of,
    /** Write an instance's state; returns the change Stage 1 receives. */
    write({
      kind,
      id,
      state,
      sinceMinutesAgo = 0,
    }: {
      kind: string;
      id: string;
      state: State | null;
      sinceMinutesAgo?: number;
    }): EntityChanged {
      const prev = of(kind).get(id)?.state ?? null;
      if (state === null) of(kind).delete(id);
      else {
        of(kind).set(id, {
          state,
          since: new Date(Date.now() - sinceMinutesAgo * 60_000),
        });
      }
      const keys = new Set([...Object.keys(prev ?? {}), ...Object.keys(state ?? {})]);
      const changedFields = [...keys].filter(
        (key) => JSON.stringify(prev?.[key]) !== JSON.stringify(state?.[key]),
      );
      return {
        kind,
        id,
        prev,
        next: state,
        delta: state ?? {},
        changedFields,
        actor: SYSTEM_ACTOR,
        occurredAt: new Date().toISOString(),
        changeId: crypto.randomUUID(),
      };
    },
    read: (kind: string) => async (ids: ReadonlyArray<string>) => {
      const out: Record<string, State> = {};
      for (const id of ids) {
        const instance = of(kind).get(id);
        if (instance) out[id] = instance.state;
      }
      return out;
    },
    statesOf,
    systemsOf,
    inMaintenance,
    /** The health-check plugin's `getBulkHealthState`, over the world. */
    healthState(systemId: string): AutomationHealthState {
      const instance = of("health").get(systemId);
      const since = instance?.since ?? new Date();
      return {
        status: String(instance?.state.status ?? "unknown"),
        inStatusSince: since,
        inStatusForMs: Date.now() - since.getTime(),
        inMaintenance: inMaintenance(systemId),
        transitionsInWindow: 0,
        transitionWindowMinutes: 60,
        evaluatedAt: new Date(),
      };
    },
  };
}

type World = ReturnType<typeof createWorld>;

/** The REAL outcome specs, with their reads answered from the world. */
function realOutcomes(world: World) {
  const sinceOf = (kind: string, id: string) => world.of(kind).get(id)?.since ?? null;
  return [
    {
      pluginId: "healthcheck",
      specs: collectOutcomeSpecs((outcomes) =>
        registerHealthOutcomes({
          outcomes,
          deps: {
            listEnabledAssignmentEnvironments: async (systemIds) =>
              new Map(
                systemIds
                  .filter((id) => world.of("health").has(id))
                  .map((id) => [id, [null]]),
              ),
            resolveSystemEnvironmentIds: async () => [],
            statusSince: async ({ entityId }) => sinceOf("health", entityId),
          },
        }),
      ),
    },
    {
      pluginId: "incident",
      specs: collectOutcomeSpecs((outcomes) =>
        registerIncidentOutcomes({
          outcomes,
          deps: {
            listOpenIncidentIdsForSystems: async (systemIds) =>
              world
                .statesOf("incident")
                .filter(
                  ({ state }) =>
                    state.status !== "resolved" &&
                    world.systemsOf(state).some((id) => systemIds.includes(id)),
                )
                .map(({ id }) => id),
            openAtSeveritySince: async ({ incidentId }) =>
              sinceOf("incident", incidentId) ?? undefined,
            latestIncidentIdForSystem: async ({ systemId }) =>
              world.statesOf("incident").find(({ state }) => world.systemsOf(state).includes(systemId))?.id,
          },
        }),
      ),
    },
    {
      pluginId: "maintenance",
      specs: collectOutcomeSpecs((outcomes) =>
        registerMaintenanceOutcomes({
          outcomes,
          deps: {
            listInProgressMaintenanceIdsForSystems: async (systemIds) =>
              world
                .statesOf("maintenance")
                .filter(
                  ({ state }) =>
                    state.status === "in_progress" &&
                    world.systemsOf(state).some((id) => systemIds.includes(id)),
                )
                .map(({ id }) => id),
            statusSince: async ({ maintenanceId }) =>
              sinceOf("maintenance", maintenanceId),
            latestMaintenanceIdForSystem: async ({ systemId }) =>
              world.statesOf("maintenance").find(({ state }) => world.systemsOf(state).includes(systemId))?.id,
          },
        }),
      ),
    },
    {
      pluginId: "slo",
      specs: collectOutcomeSpecs((outcomes) =>
        registerSloOutcomes({
          outcomes,
          deps: {
            listObjectiveIdsBySystems: async (systemIds) => {
              const bySystem = new Map<string, string[]>();
              for (const { id, state } of world.statesOf("slo")) {
                const systemId = String(state.systemId);
                if (!systemIds.includes(systemId)) continue;
                bySystem.set(systemId, [...(bySystem.get(systemId) ?? []), id]);
              }
              return bySystem;
            },
            getBudgetEvaluations: async () => new Map(),
          },
        }),
      ),
    },
  ];
}

// ─── Stand-in actions (same qualified ids, record their rendered config) ──

interface ActionCall {
  action: string;
  config: Record<string, unknown>;
  contextKey: string | null;
}

/** What the stand-ins answer; a scenario may change it before it runs. */
interface ActionAnswers {
  aiFatal: boolean;
  jiraTicketFound: boolean;
}

const looseConfig = new Versioned({
  version: 1,
  schema: z.object({}).passthrough(),
});

function standInActions({
  calls,
  answers,
}: {
  calls: ActionCall[];
  answers: ActionAnswers;
}): Array<{
  pluginId: string;
  action: DefinedAction;
  artifactType?: ArtifactTypeDefinition;
}> {
  // A loose object schema: the engine validates every produced artifact, and
  // the stand-ins return only the fields the templates read.
  const artifact = (id: string) =>
    defineArtifactType({ id, label: id, schema: z.object({}).passthrough() });
  const standIn = ({
    pluginId,
    id,
    produces,
    result,
  }: {
    pluginId: string;
    id: string;
    produces?: string;
    result?: (config: Record<string, unknown>) => Record<string, unknown>;
  }) => {
    const artifactType = produces ? artifact(produces) : undefined;
    return {
      pluginId,
      artifactType,
      action: defineAction({ category: "Test",
        id,
        label: id,
        config: looseConfig,
        produces: artifactType,
        execute: async (ctx) => {
          const config = ctx.config;
          calls.push({
            action: `${pluginId}.${id}`,
            config,
            contextKey: ctx.contextKey,
          });
          return { ok: true, artifact: result?.(config) };
        },
      }),
    };
  };
  let incidents = 0;
  let windows = 0;
  // incident.create produces the REAL incident artifact type, so its
  // lifecycle (closes when the incident resolves) runs in the scenarios.
  const createIncident = {
    pluginId: "incident",
    artifactType: incidentArtifactType,
    action: defineAction({ category: "Test",
      id: "create",
      label: "create",
      config: looseConfig,
      produces: incidentArtifactType,
      execute: async (ctx) => {
        const config = ctx.config;
        calls.push({ action: "incident.create", config, contextKey: ctx.contextKey });
        return {
          ok: true,
          artifact: {
            incidentId: `inc-${++incidents}`,
            status: "investigating",
            severity: String(config.severity ?? "major"),
            systemIds: Array.isArray(config.systemIds) ? config.systemIds.map(String) : [],
          },
        };
      },
    }),
  };
  return [
    createIncident,
    standIn({ pluginId: "incident", id: "resolve" }),
    standIn({ pluginId: "incident", id: "add_update" }),
    standIn({ pluginId: "healthcheck", id: "run_now" }),
    standIn({
      pluginId: "maintenance",
      id: "create",
      produces: "window",
      result: (config) => ({
        maintenanceId: `win-${++windows}`,
        endAt: config.endAt,
      }),
    }),
    standIn({ pluginId: "maintenance", id: "add_update" }),
    standIn({ pluginId: "catalog", id: "update_metadata" }),
    standIn({
      pluginId: "automation",
      id: "ai_analyze",
      produces: "analysis",
      result: () => ({
        summary: "Checks are failing.",
        data: {
          fatal: answers.aiFatal,
          severity: answers.aiFatal ? "critical" : "low",
          title: "Payments API down",
          description: "Checks failing.",
        },
      }),
    }),
    standIn({ pluginId: "automation", id: "notify_user" }),
    standIn({ pluginId: "automation", id: "log" }),
    standIn({
      pluginId: "integration-jira",
      id: "search_issues",
      produces: "issue_search",
      result: () => ({
        found: answers.jiraTicketFound,
        firstIssueKey: answers.jiraTicketFound ? "OPS-7" : undefined,
      }),
    }),
    standIn({ pluginId: "integration-jira", id: "create_issue" }),
    standIn({ pluginId: "integration-jira", id: "add_comment" }),
    standIn({ pluginId: "integration-jira", id: "transition_issue" }),
  ];
}

// ─── The engine, wired ──────────────────────────────────────────────────

/** Fill every `REPLACE_...` placeholder of a template. */
function fill(template: AutomationTemplateInput): LoadedAutomation {
  let json = JSON.stringify(template.definition);
  for (const [placeholder, value] of Object.entries(FILLED)) {
    json = json.replaceAll(placeholder, value);
  }
  expect(json).not.toMatch(/REPLACE_[A-Z_]+/);
  return {
    id: template.id,
    name: resolveText(template.label),
    status: "enabled",
    definition: AutomationDefinitionSchema.parse(JSON.parse(json)),
    runAs: "app-automation",
  };
}

function storeOf(automations: LoadedAutomation[]): AutomationStore {
  const byId = new Map(automations.map((a) => [a.id, a]));
  const nope = async (): Promise<never> => {
    throw new Error("not used in scenarios");
  };
  return {
    create: nope,
    update: nope,
    delete: async () => {},
    toggle: nope,
    getById: async (id) => {
      const a = byId.get(id);
      return a
        ? {
            ...a,
            description: undefined,
            managedBy: undefined,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : undefined;
    },
    list: async () => ({ items: [], total: 0 }),
    listGroups: async () => [],
    findEnabledByTriggerEvent: async (event) =>
      automations.filter((a) => a.definition.triggers.some((t) => t.event === event)),
    listEnabled: async () => automations,
  };
}

/** Entity-driven triggers of the maintenance plugin (wait_for_trigger). */

function scenario(template: AutomationTemplateInput) {
  const world = createWorld();
  const automation = fill(template);
  const automationStore = storeOf([automation]);

  const outcomeRegistry = createOutcomeRegistry();
  for (const { pluginId, specs } of realOutcomes(world)) {
    for (const spec of specs) outcomeRegistry.register(spec, testPluginMetadata({ pluginId }));
  }
  const triggers = createTriggerRegistry();
  const changeDerivers = createChangeDeriverRegistry();
  const noop = () => {};
  compileOutcomes({
    outcomes: outcomeRegistry.getOutcomes(),
    triggerRegistry: triggers,
    changeDerivers,
    logger: { debug: noop, info: noop, warn: noop, error: noop } as never,
  });
  // What each plugin's `defineEntity` registers: its triggers, their
  // validated payload builders and the kind's domain payload mapper.
  for (const trigger of maintenanceTriggers) {
    triggers.register(toTriggerDefinition(trigger), testPluginMetadata({ pluginId: "maintenance" }));
  }
  changeDerivers.register(
    entityChangeRegistration({
      pluginId: "maintenance",
      entity: maintenanceEntity,
      triggers: maintenanceTriggers,
      toPayload: maintenanceChangeToPayload,
    }),
  );
  changeDerivers.register(
    entityChangeRegistration({
      pluginId: "healthcheck",
      entity: healthEntity,
      triggers: [],
      toPayload: healthChangeToPayload,
    }),
  );
  changeDerivers.register(
    entityChangeRegistration({
      pluginId: "incident",
      entity: incidentEntity,
      triggers: [],
      toPayload: incidentChangeToPayload,
    }),
  );

  const calls: ActionCall[] = [];
  const answers: ActionAnswers = { aiFatal: true, jiraTicketFound: false };
  const actions = createActionRegistry();
  const artifactTypes = createArtifactTypeRegistry();
  for (const { pluginId, action, artifactType } of standInActions({ calls, answers })) {
    actions.register(action, testPluginMetadata({ pluginId }));
    // Register what each stand-in produces, like the real plugin does.
    if (artifactType) artifactTypes.register(artifactType, testPluginMetadata({ pluginId }));
  }

  const harness = makeDispatchDeps({
    actions,
    artifactTypes,
    triggers,
    withConcurrencyLock: true,
    entityResolverFor: (kind) => world.read(kind),
    healthStateProvider: {
      getHealthState: async ({ systemId }) => world.healthState(systemId),
      getBulkHealthState: async ({ systemIds }) => ({
        states: Object.fromEntries(systemIds.map((id) => [id, world.healthState(id)])),
      }),
    },
  });
  const targets = lookupOf(catalogProviders());
  harness.deps.outcomes = {
    outcomes: outcomeRegistry,
    targets,
    readerForApplication: async () => fakeReader,
    latchStore: createInMemoryLatchStore(),
  };
  harness.deps.outcomeConditions = { outcomes: outcomeRegistry, targets };

  /** Write a state and run the change through Stage 1 and Stage 2. */
  const lifecycleTypes = [...lifecycleTypesByKind(artifactTypes.getArtifactTypes()).values()].flat();
  const change = async (input: Parameters<World["write"]>[0]) => {
    const changed = world.write(input);
    // The artifact lifecycle subscriber (one pod per change in production).
    await closeArtifactsForChange({
      change: changed,
      types: lifecycleTypes,
      store: harness.artifacts.store,
    });
    const jobs = await routeEntityChange({
      deps: harness.deps,
      automationStore,
      changeDerivers,
      changed,
    });
    for (const job of jobs) {
      await handleDispatchJob({ deps: harness.deps, automationStore, changeDerivers, job });
    }
  };

  return {
    world,
    automation,
    calls,
    answers,
    harness,
    change,
    health: (systemId: string, status: string, sinceMinutesAgo = 0) =>
      change({
        kind: "health",
        id: systemId,
        state: { status, healthyChecks: status === "healthy" ? 2 : 0, totalChecks: 2 },
        sinceMinutesAgo,
      }),
    maintenance: (id: string, status: string, systemIds: string[]) =>
      change({
        kind: "maintenance",
        id,
        state: {
          status,
          systemIds,
          startAt: new Date(Date.now() - 60_000).toISOString(),
          endAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
        },
      }),
    incident: (id: string, status: string, systemIds: string[], severity = "major") =>
      change({ kind: "incident", id, state: { status, severity, systemIds } }),
    /** Expire every armed `for:` dwell now (the dwell queue's job). */
    expireDwells: async () => {
      for (const dwell of [...harness.dwells.dwells.values()]) {
        await fireDwell({
          deps: harness.deps,
          automationStore,
          dwell,
          startRun: startRunRespectingMode,
        });
      }
    },
    /** Fire a hook-backed trigger of the template straight into the engine. */
    fire: (input: { triggerId: string; event: string; payload: Record<string, unknown>; contextKey: string }) =>
      dispatchTrigger(harness.deps, {
        automation,
        triggerId: input.triggerId,
        triggerEventId: input.event,
        payload: input.payload,
        contextKey: input.contextKey,
      }),
    actionsCalled: () => calls.map((c) => c.action),
    runs: () => [...harness.runs.runs.values()],
  };
}

/** Seed a state without routing it (the world before the scenario). */
function seedHealth(s: ReturnType<typeof scenario>, systemIds: string[], status = "healthy") {
  for (const id of systemIds) {
    s.world.write({
      kind: "health",
      id,
      state: { status, healthyChecks: 2, totalChecks: 2 },
      sinceMinutesAgo: 60,
    });
  }
}

// ─── Incident: open an incident when a system stays down ─────────────────

describe("template: open an incident when a system stays down", () => {
  it("opens one incident after 10 minutes down and resolves it after 10 healthy minutes", async () => {
    const s = scenario(openIncidentOnSustainedOutage);
    seedHealth(s, [API, DB]);
    await s.health(API, "unhealthy");
    // Armed, not fired: the 10 minutes have not passed.
    expect(s.actionsCalled()).toEqual([]);
    expect(s.harness.dwells.dwells.size).toBe(1);

    await s.expireDwells();
    expect(s.calls[0]).toMatchObject({
      action: "incident.create",
      config: { systemIds: [API], severity: "major", dedupe_open_for_system: true },
      contextKey: API,
    });
    expect(s.runs()[0]?.status).toBe("waiting");

    // Healthy again, but only just: the run keeps waiting.
    await s.health(API, "healthy");
    expect(s.actionsCalled()).toEqual(["incident.create"]);
    // Healthy for 10 minutes: resolved.
    await s.health(API, "healthy", 11);
    await s.change({
      kind: "health",
      id: API,
      state: { status: "healthy", healthyChecks: 2, totalChecks: 2, tick: 1 },
      sinceMinutesAgo: 11,
    });
    expect(s.actionsCalled()).toEqual(["incident.create", "incident.resolve"]);
    expect(s.runs()[0]?.status).toBe("success");
  });

  it("counts degraded as down", async () => {
    const s = scenario(openIncidentOnSustainedOutage);
    seedHealth(s, [API]);
    await s.health(API, "degraded");
    await s.expireDwells();
    expect(s.actionsCalled()).toEqual(["incident.create"]);
  });

  it("ignores a blip that recovers within 10 minutes", async () => {
    const s = scenario(openIncidentOnSustainedOutage);
    seedHealth(s, [API]);
    await s.health(API, "unhealthy");
    await s.health(API, "healthy");
    expect(s.harness.dwells.dwells.size).toBe(0);
    await s.expireDwells();
    expect(s.actionsCalled()).toEqual([]);
  });

  it("ignores a system outside the target", async () => {
    const s = scenario(openIncidentOnSustainedOutage);
    seedHealth(s, [OTHER]);
    await s.health(OTHER, "unhealthy");
    await s.expireDwells();
    expect(s.harness.dwells.dwells.size).toBe(0);
    expect(s.actionsCalled()).toEqual([]);
  });

  it("skips a system in maintenance, but not its neighbor in the same group", async () => {
    const s = scenario(openIncidentOnSustainedOutage);
    seedHealth(s, [API, DB]);
    await s.maintenance("win-api", "in_progress", [API]);
    await s.health(API, "unhealthy");
    await s.expireDwells();
    expect(s.actionsCalled()).toEqual([]);

    // DB is in the same group and NOT in maintenance: it still gets one.
    await s.health(DB, "unhealthy");
    await s.expireDwells();
    expect(s.calls).toEqual([
      expect.objectContaining({ action: "incident.create", contextKey: DB }),
    ]);
  });
});

// ─── Incident: open an incident when a system flaps ──────────────────────

describe("template: open an incident when a system flaps", () => {
  async function flap(s: ReturnType<typeof scenario>, systemId: string, times: number) {
    for (let i = 0; i < times; i++) {
      await s.health(systemId, "unhealthy");
      await s.health(systemId, "healthy");
    }
  }

  it("opens one incident on the 3rd outage within the hour, not on later ones", async () => {
    const s = scenario(openIncidentOnFlapping);
    seedHealth(s, [API]);
    await flap(s, API, 2);
    expect(s.actionsCalled()).toEqual([]);
    await flap(s, API, 3);
    expect(s.calls).toEqual([
      expect.objectContaining({
        action: "incident.create",
        config: expect.objectContaining({ systemIds: [API], severity: "minor" }),
      }),
    ]);
  });

  it("does not count a degraded -> unhealthy step while already down", async () => {
    const s = scenario(openIncidentOnFlapping);
    seedHealth(s, [API]);
    await s.health(API, "degraded");
    await s.health(API, "unhealthy");
    await s.health(API, "degraded");
    await s.health(API, "unhealthy");
    expect(s.actionsCalled()).toEqual([]);
  });

  it("ignores flapping in maintenance and outside the target", async () => {
    const s = scenario(openIncidentOnFlapping);
    seedHealth(s, [API, OTHER]);
    await flap(s, OTHER, 3);
    await s.maintenance("win-api", "in_progress", [API]);
    await flap(s, API, 3);
    expect(s.actionsCalled()).toEqual([]);
  });
});

// ─── Health: AI severity escalation ──────────────────────────────────────

describe("template: AI severity escalation", () => {
  it("pages critically when AI calls the failure fatal", async () => {
    const s = scenario(aiSeverityEscalation);
    seedHealth(s, [API]);
    await s.health(API, "degraded");
    expect(s.actionsCalled()).toEqual(["automation.ai_analyze", "automation.notify_user"]);
    expect(s.calls[1]?.config).toMatchObject({ userId: "user-1", importance: "critical" });
    expect(String(s.calls[0]?.config.prompt)).toContain("from healthy to degraded");
  });

  it("only logs a non-fatal degradation", async () => {
    const s = scenario(aiSeverityEscalation);
    s.answers.aiFatal = false;
    seedHealth(s, [API]);
    await s.health(API, "unhealthy");
    expect(s.actionsCalled()).toEqual(["automation.ai_analyze", "automation.log"]);
  });

  it("ignores maintenance, other systems and a step between two bad states", async () => {
    const s = scenario(aiSeverityEscalation);
    seedHealth(s, [API, DB, OTHER]);
    await s.health(OTHER, "unhealthy");
    await s.maintenance("win-api", "in_progress", [API]);
    await s.health(API, "unhealthy");
    seedHealth(s, [DB], "degraded");
    await s.health(DB, "unhealthy");
    expect(s.actionsCalled()).toEqual([]);
  });
});

// ─── Health: re-check after maintenance or incident ──────────────────────

describe("template: re-check a system when its maintenance ends or its incident is resolved", () => {
  it("runs the check when the system's window completes", async () => {
    const s = scenario(recheckAfterMaintenanceOrIncident);
    await s.maintenance("win-1", "in_progress", [API, DB]);
    expect(s.actionsCalled()).toEqual([]);
    await s.maintenance("win-1", "completed", [API, DB]);
    expect(s.calls).toEqual([
      expect.objectContaining({
        action: "healthcheck.run_now",
        config: { systemId: API, configurationId: "check-1" },
      }),
    ]);
  });

  it("runs the check when the system's incident is resolved", async () => {
    const s = scenario(recheckAfterMaintenanceOrIncident);
    await s.incident("inc-1", "investigating", [API]);
    await s.incident("inc-1", "identified", [API]);
    expect(s.actionsCalled()).toEqual([]);
    await s.incident("inc-1", "resolved", [API]);
    expect(s.actionsCalled()).toEqual(["healthcheck.run_now"]);
  });

  it("ignores other systems' windows and incidents", async () => {
    const s = scenario(recheckAfterMaintenanceOrIncident);
    await s.maintenance("win-2", "in_progress", [OTHER]);
    await s.maintenance("win-2", "completed", [OTHER]);
    await s.incident("inc-2", "investigating", [OTHER]);
    await s.incident("inc-2", "resolved", [OTHER]);
    expect(s.actionsCalled()).toEqual([]);
  });
});

// ─── SLO: warn when little downtime is left ────────────────────────────

describe("template: warn me when an SLO has little downtime left", () => {
  const slo = (s: ReturnType<typeof scenario>, id: string, systemId: string, budget: number) =>
    s.change({
      kind: "slo",
      id,
      state: {
        objectiveId: id,
        systemId,
        target: 99.9,
        budgetRemainingPercent: budget,
        currentStreak: 0,
        bestStreak: 0,
      },
    });

  it("warns once when the budget drops below 25%, again only after it recovered", async () => {
    const s = scenario(warnOnLowErrorBudget);
    await slo(s, "obj-1", API, 40);
    await slo(s, "obj-1", API, 30);
    expect(s.actionsCalled()).toEqual([]);
    await slo(s, "obj-1", API, 20);
    expect(s.calls).toEqual([
      expect.objectContaining({
        action: "automation.notify_user",
        config: expect.objectContaining({
          userId: "user-1",
          body: expect.stringContaining("Only 20% of the allowed downtime of an SLO is left"),
        }),
      }),
    ]);
    await slo(s, "obj-1", API, 15);
    expect(s.calls).toHaveLength(1);
    await slo(s, "obj-1", API, 30);
    await slo(s, "obj-1", API, 10);
    expect(s.calls).toHaveLength(2);
  });

  it("ignores another system's objective", async () => {
    const s = scenario(warnOnLowErrorBudget);
    await slo(s, "obj-2", OTHER, 40);
    await slo(s, "obj-2", OTHER, 10);
    expect(s.actionsCalled()).toEqual([]);
  });
});

// ─── Jira: AI triage and file a bug / close it on recovery ───────────────

describe("template: AI triage and file Jira bug", () => {
  it("files a labeled bug when a system in the target degrades", async () => {
    const s = scenario(aiTriageFileJiraBug);
    seedHealth(s, [API]);
    await s.health(API, "degraded");
    expect(s.actionsCalled()).toEqual([
      "automation.ai_analyze",
      "integration-jira.search_issues",
      "integration-jira.create_issue",
    ]);
    expect(s.calls[2]?.config).toMatchObject({
      projectKey: "OPS",
      summary: "Payments API down",
      fieldMappings: [{ fieldKey: "labels", value: `checkstack-sys-${API}` }],
    });
  });

  it("files nothing when an open ticket exists, in maintenance or outside the target", async () => {
    const found = scenario(aiTriageFileJiraBug);
    found.answers.jiraTicketFound = true;
    seedHealth(found, [API]);
    await found.health(API, "unhealthy");
    expect(found.actionsCalled()).not.toContain("integration-jira.create_issue");

    const s = scenario(aiTriageFileJiraBug);
    seedHealth(s, [API, OTHER]);
    await s.health(OTHER, "unhealthy");
    await s.maintenance("win-api", "in_progress", [API]);
    await s.health(API, "unhealthy");
    expect(s.actionsCalled()).toEqual([]);
  });
});

describe("template: close Jira ticket on recovery", () => {
  it("comments on and transitions the system's ticket when it recovers", async () => {
    const s = scenario(jiraCommentTransitionOnRecovery);
    s.answers.jiraTicketFound = true;
    seedHealth(s, [API], "unhealthy");
    await s.health(API, "healthy");
    expect(s.actionsCalled()).toEqual([
      "integration-jira.search_issues",
      "integration-jira.add_comment",
      "integration-jira.transition_issue",
    ]);
    expect(s.calls[0]?.config).toMatchObject({ labels: `checkstack-sys-${API}` });
    expect(s.calls[2]?.config).toMatchObject({ issueKey: "OPS-7", transitionId: "31" });
  });

  it("ignores other systems and a change that is not a recovery", async () => {
    const s = scenario(jiraCommentTransitionOnRecovery);
    s.answers.jiraTicketFound = true;
    seedHealth(s, [OTHER], "unhealthy");
    seedHealth(s, [API]);
    await s.health(OTHER, "healthy");
    await s.change({
      kind: "health",
      id: API,
      state: { status: "healthy", healthyChecks: 1, totalChecks: 2 },
    });
    expect(s.actionsCalled()).toEqual([]);
  });
});

// ─── Jira: mirror Jira issues as incidents (find_artifact) ───────────────

describe("template: mirror Jira issues as incidents", () => {
  const issue = (key: string, lifecycle: string) => ({
    triggerId: "jira",
    event: "integration-jira.issue_lifecycle",
    contextKey: `jira-1:${key}`,
    payload: {
      lifecycle,
      issueKey: key,
      summary: `Issue ${key}`,
      issueUrl: `https://jira.example/browse/${key}`,
      status: "In Progress",
      changes: { fields: ["status"] },
      contextKey: `jira-1:${key}`,
    },
  });

  it("finds the incident the opened run created and updates, then resolves THAT one", async () => {
    const s = scenario(mirrorJiraIssuesAsIncidents);
    await s.fire(issue("OPS-1", "opened"));
    await s.fire(issue("OPS-2", "opened"));
    await s.fire(issue("OPS-1", "updated"));
    await s.fire(issue("OPS-1", "closed"));
    expect(s.calls.map((c) => [c.action, c.config.incidentId])).toEqual([
      ["incident.create", undefined],
      ["incident.create", undefined],
      ["incident.add_update", "inc-1"],
      ["incident.resolve", "inc-1"],
    ]);
  });

  it("posts nothing once the incident was resolved, because its artifact closed", async () => {
    const s = scenario(mirrorJiraIssuesAsIncidents);
    await s.fire(issue("OPS-1", "opened"));
    // Someone resolves the incident in Checkstack: the lifecycle closes the
    // incident artifact, so "the open incident for OPS-1" is gone.
    await s.incident("inc-1", "resolved", [API]);
    await s.fire(issue("OPS-1", "updated"));
    await s.fire(issue("OPS-1", "closed"));
    expect(s.actionsCalled()).toEqual(["incident.create"]);
    expect(s.harness.artifacts.artifacts[0]?.closedAt).not.toBeNull();
  });

  it("does nothing on update or close for an issue that never got an incident", async () => {
    const s = scenario(mirrorJiraIssuesAsIncidents);
    await s.fire(issue("OPS-1", "opened"));
    await s.fire(issue("OPS-9", "updated"));
    await s.fire(issue("OPS-9", "closed"));
    expect(s.actionsCalled()).toEqual(["incident.create"]);
  });
});

// ─── Maintenance: extend a window to a dependent system ──────────────────

describe("template: put a dependent system into maintenance with its upstream", () => {
  it("covers the dependent system while the upstream window runs, ends it early with the upstream", async () => {
    const s = scenario(extendMaintenanceToDependentSystem);
    // Scheduled first: nothing yet.
    await s.maintenance("win-up", "scheduled", [UPSTREAM]);
    expect(s.actionsCalled()).toEqual([]);
    await s.maintenance("win-up", "in_progress", [UPSTREAM]);
    expect(s.calls[0]).toMatchObject({
      action: "maintenance.create",
      config: { systemIds: [DEPENDENT], suppressNotifications: true },
      contextKey: "win-up",
    });
    // An edit of the running window starts no second dependent window.
    await s.maintenance("win-up", "in_progress", [UPSTREAM, OTHER]);
    expect(s.actionsCalled()).toEqual(["maintenance.create"]);

    // The upstream window ends early: the dependent window is closed too.
    await s.maintenance("win-up", "completed", [UPSTREAM, OTHER]);
    expect(s.calls[1]).toMatchObject({
      action: "maintenance.add_update",
      config: { maintenanceId: "win-1", statusChange: "completed" },
    });
  });

  it("covers a window created already in progress", async () => {
    const s = scenario(extendMaintenanceToDependentSystem);
    await s.maintenance("win-now", "in_progress", [UPSTREAM]);
    expect(s.actionsCalled()).toEqual(["maintenance.create"]);
  });

  it("ignores other systems, a window already covering the dependent, and its own window", async () => {
    const s = scenario(extendMaintenanceToDependentSystem);
    await s.maintenance("win-other", "in_progress", [OTHER]);
    await s.maintenance("win-both", "in_progress", [UPSTREAM, DEPENDENT]);
    await s.maintenance("win-dep", "in_progress", [DEPENDENT]);
    expect(s.actionsCalled()).toEqual([]);
  });
});

// ─── Catalog: record the last incident on each affected system ───────────

describe("template: record the last incident on each affected system", () => {
  it("writes the incident onto every affected system when it opens", async () => {
    const s = scenario(recordLastIncidentOnSystems);
    await s.incident("inc-9", "investigating", [API, OTHER], "critical");
    expect(s.calls.map((c) => c.config)).toEqual([
      expect.objectContaining({
        systemId: API,
        strategy: "merge",
        metadata: expect.objectContaining({
          last_incident_id: "inc-9",
          last_incident_severity: "critical",
        }),
      }),
      expect.objectContaining({ systemId: OTHER }),
    ]);
  });

  it("ignores an incident outside the target and later changes of an incident", async () => {
    const s = scenario(recordLastIncidentOnSystems);
    await s.incident("inc-10", "investigating", [OTHER]);
    s.world.write({
      kind: "incident",
      id: "inc-11",
      state: { status: "investigating", severity: "minor", systemIds: [API] },
    });
    await s.incident("inc-11", "identified", [API]);
    await s.incident("inc-11", "resolved", [API]);
    expect(s.actionsCalled()).toEqual([]);
  });
});
