/**
 * A `wait_for_trigger` on an ENTITY-DRIVEN trigger (e.g. `maintenance.updated`)
 * resumes when Stage 1 routes a matching entity change.
 *
 * Regression guard: entity-driven triggers have no hook, so the hook path
 * (`handleTriggerFiring` -> wake waiting runs) never saw their events and such
 * a wait only ever ended by its timeout. Stage 1 now routes a wake job for
 * every derived (non-outcome) event, matched by event id and the context key
 * the trigger derives from its payload, and Stage 2 resumes the run.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  AutomationDefinitionSchema,
  type EntityChanged,
} from "@checkstack/automation-common";
import { SYSTEM_ACTOR, entityKind, testPluginMetadata } from "@checkstack/common";

import { createActionRegistry } from "../action-registry";
import type { AutomationStore } from "../automation-store";
import { createChangeDeriverRegistry } from "../entity/change-derivers";
import { defineEntityTrigger, deriveEntityTriggerEvents, entityTriggerPayload, toTriggerDefinition } from "@checkstack/automation-backend-api";
import { defineEntityType } from "@checkstack/automation-backend-api";
import { createTriggerRegistry } from "../trigger-registry";
import { collectDefinitionIssues } from "../validate-definition";
import { createOutcomeRegistry } from "../outcomes/outcome-registry";
import { compileOutcomes } from "../outcomes/outcome-compiler";
import { healthOutcome } from "./outcome-test-fixtures";
import { dispatchTrigger } from "./engine";
import { routeEntityChange } from "./stage1-router";
import { handleDispatchJob } from "./stage2-dispatch";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import type { LoadedAutomation } from "./types";

const noop = () => {};
const logger = { debug: noop, info: noop, warn: noop, error: noop } as never;

/** The "window" entity the trigger watches. */
const windowEntity = defineEntityType({
  kind: entityKind("window"),
  state: z.object({ status: z.string() }),
});

/** A "window updated" trigger, keyed on the window id like maintenance's. */
const windowUpdated = defineEntityTrigger({ category: "Test",
  entity: windowEntity,
  id: "updated",
  label: "Window updated",
  description: "A window changed",
  payloadSchema: z.object({ windowId: z.string(), status: z.string() }),
  toPayload: (changed) => ({
    windowId: changed.id,
    status: changed.next?.status ?? changed.prev?.status ?? "",
  }),
  contextKey: ({ payload }) => payload.windowId,
  when: (changed) => changed.prev !== null && changed.next !== null,
});

function storeFor(automation: LoadedAutomation): AutomationStore {
  const nope = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    create: nope,
    update: nope,
    delete: async () => {},
    toggle: nope,
    getById: async (id) =>
      id === automation.id
        ? {
            ...automation,
            description: undefined,
            managedBy: undefined,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : undefined,
    list: async () => ({ items: [], total: 0 }),
    listGroups: async () => [],
    findEnabledByTriggerEvent: async () => [],
    listEnabled: async () => [],
  };
}

function setup() {
  const triggers = createTriggerRegistry();
  triggers.register(toTriggerDefinition(windowUpdated), testPluginMetadata({ pluginId: "win" }));
  const changeDerivers = createChangeDeriverRegistry();
  changeDerivers.register({
    owner: { pluginId: "fake" },
    kind: "window",
    derive: (changed) =>
      deriveEntityTriggerEvents({ pluginId: "win", triggers: [windowUpdated], changed }),
    triggerPayloads: new Map([
      [
        "win.updated",
        (changed: EntityChanged) =>
          entityTriggerPayload({ trigger: windowUpdated, changed }),
      ],
    ]),
  });
  const actions = createActionRegistry();
  const recorder = makeRecordingAction();
  actions.register(recorder.definition, testPlugin);
  const harness = makeDispatchDeps({ actions, triggers });
  const automation: LoadedAutomation = {
    id: "auto-1",
    name: "Waits for the window to end",
    status: "enabled",
    runAs: "app-1",
    definition: AutomationDefinitionSchema.parse({
      name: "Waits for the window to end",
      triggers: [{ event: "test.start" }],
      actions: [
        {
          wait_for_trigger: {
            event: "win.updated",
            filter: "trigger.payload.status == 'completed'",
          },
        },
        { action: "test.record", config: { value: "{{ resume.payload.status }}" } },
      ],
    }),
  };
  const automationStore = storeFor(automation);

  const change = async ({ id, status }: { id: string; status: string }) => {
    const changed: EntityChanged = {
      kind: "window",
      id,
      prev: { status: "in_progress" },
      next: { status },
      delta: { status },
      changedFields: ["status"],
      actor: SYSTEM_ACTOR,
      occurredAt: new Date().toISOString(),
      changeId: crypto.randomUUID(),
    };
    const jobs = await routeEntityChange({
      deps: harness.deps,
      automationStore,
      changeDerivers,
      changed,
    });
    for (const job of jobs) {
      await handleDispatchJob({ deps: harness.deps, automationStore, changeDerivers, job });
    }
    return jobs;
  };
  return { ...harness, automation, recorder, change };
}

describe("wait_for_trigger on an entity-driven trigger", () => {
  it("resumes on the matching change of the run's own entity, filter respected", async () => {
    const h = setup();
    const { runId, status } = await dispatchTrigger(h.deps, {
      automation: h.automation,
      triggerId: "start",
      triggerEventId: "test.start",
      payload: {},
      contextKey: "w1",
    });
    expect(status).toBe("waiting");

    // Another window: not this run's context key.
    expect(await h.change({ id: "w2", status: "completed" })).toEqual([]);
    // This window, but the filter does not pass yet.
    await h.change({ id: "w1", status: "paused" });
    expect(h.runs.runs.get(runId)?.status).toBe("waiting");

    const jobs = await h.change({ id: "w1", status: "completed" });
    expect(jobs.map((job) => job.reason)).toEqual(["wake"]);
    expect(h.runs.runs.get(runId)?.status).toBe("success");
    // The run continues with the event that satisfied the wait (`resume.payload`).
    expect(h.recorder.calls.map((call) => call.value)).toEqual(["completed"]);
  });
});

describe("wait_for_trigger validation", () => {
  it("rejects an unknown event and an outcome, accepts an entity-driven trigger", async () => {
    const triggers = createTriggerRegistry();
    triggers.register(toTriggerDefinition(windowUpdated), testPluginMetadata({ pluginId: "win" }));
    const outcomes = createOutcomeRegistry();
    outcomes.register(healthOutcome(), testPluginMetadata({ pluginId: "healthcheck" }));
    compileOutcomes({
      outcomes: outcomes.getOutcomes(),
      triggerRegistry: triggers,
      changeDerivers: createChangeDeriverRegistry(),
      logger,
    });
    const actions = createActionRegistry();
    const issuesFor = (event: string) =>
      collectDefinitionIssues(
        {
          name: "W",
          triggers: [{ event: "win.updated" }],
          actions: [{ wait_for_trigger: { event } }],
        },
        { triggerRegistry: triggers, actionRegistry: actions },
      );

    expect(await issuesFor("win.updated")).toEqual([]);
    const unknown = await issuesFor("win.nope");
    expect(unknown).toEqual([
      expect.objectContaining({
        path: ["actions", 0, "wait_for_trigger", "event"],
        message: expect.stringContaining("Unknown trigger"),
      }),
    ]);
    const outcome = await issuesFor("healthcheck.system_becomes_unhealthy");
    expect(outcome).toEqual([
      expect.objectContaining({ message: expect.stringContaining("Wait until") }),
    ]);
  });
});
