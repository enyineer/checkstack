import { describe, expect, it } from "bun:test";
import { SYSTEM_ACTOR } from "@checkstack/common";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { createActionRegistry } from "../action-registry";
import type { AutomationStore } from "../automation-store";
import { endRun } from "./execution";
import {
  AUTOMATION_QUEUE_LIMIT,
  createQueueDrainRequester,
  drainRunQueue,
  queueFullReason,
  QUEUE_DRAIN_QUEUE_NAME,
  QUEUE_LIMIT,
} from "./run-queue";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import { handleTriggerFiring } from "./trigger-subscriber";
import type { LoadedAutomation } from "./types";

function setup(overrides: Record<string, unknown> = {}) {
  const record = makeRecordingAction();
  const actions = createActionRegistry();
  actions.register(record.definition, testPlugin);
  const { deps, runs, queue } = makeDispatchDeps({ actions, withConcurrencyLock: true });
  const automation: LoadedAutomation = {
    id: "auto-1",
    name: "Queued",
    status: "enabled",
    runAs: "app-test",
    definition: AutomationDefinitionSchema.parse({
      name: "Queued",
      triggers: [{ event: "test.event" }],
      actions: [
        { wait_for_trigger: { event: "release.event" } },
        { action: "test.record", config: { value: "{{ trigger.payload.id }}" } },
      ],
      mode: "queued",
      ...overrides,
    }),
  };
  const automationStore = {
    getById: async () => ({ ...automation, createdAt: new Date(), updatedAt: new Date() }),
    findEnabledByTriggerEvent: async (event: string) =>
      event === "test.event" ? [automation] : [],
  } as unknown as AutomationStore;
  deps.requestQueueDrain = createQueueDrainRequester({
    queueManager: queue.manager,
    runStore: () => deps.runStore,
    logger: deps.logger,
  });
  const fire = (id: string) =>
    handleTriggerFiring({
      deps,
      automationStore,
      qualifiedEventId: "test.event",
      triggerPayload: { id },
      actor: SYSTEM_ACTOR,
      contextKey: null,
    });
  const drain = () => drainRunQueue({ deps, automationStore, automationId: automation.id });
  const byStatus = (status: string) =>
    [...runs.runs.values()].filter((run) => run.status === status);
  /** End the active run as the engine does, without starting the next. */
  const endActive = async () => {
    for (const run of byStatus("waiting")) {
      await endRun({ deps, runId: run.id, status: "success" });
    }
  };
  const drainJobs = () => queue.jobs.filter((job) => job.queue === QUEUE_DRAIN_QUEUE_NAME);
  return { deps, runs, automation, fire, drain, byStatus, endActive, drainJobs, record };
}

describe("queued mode", () => {
  it("lets a new event wait while a run is active, one at a time although max_runs is 10", async () => {
    const t = setup();
    await t.fire("1");
    await t.fire("2");
    expect(t.byStatus("waiting")).toHaveLength(1);
    expect(t.byStatus("pending").map((r) => r.triggerPayload)).toEqual([{ id: "2" }]);
    expect(t.drainJobs()).toHaveLength(1);
  });

  it("starts nothing while the run before is active", async () => {
    const t = setup();
    await t.fire("1");
    await t.fire("2");
    await t.drain();
    expect(t.byStatus("pending")).toHaveLength(1);
  });

  it("starts the one that arrived first once the run ends", async () => {
    const t = setup();
    for (const id of ["1", "2", "3"]) await t.fire(id);
    await t.endActive();
    await t.drain();
    expect(t.byStatus("waiting").map((r) => r.triggerPayload)).toEqual([{ id: "2" }]);
    expect(t.byStatus("pending").map((r) => r.triggerPayload)).toEqual([{ id: "3" }]);
  });

  it("starts as many as parallel allows after the mode changed", async () => {
    const t = setup();
    for (const id of ["1", "2", "3", "4"]) await t.fire(id);
    t.automation.definition = { ...t.automation.definition, mode: "parallel", max_runs: 3 };
    await t.drain();
    expect(t.byStatus("waiting")).toHaveLength(3);
    expect(t.byStatus("pending")).toHaveLength(1);
  });

  it("cancels what waits once the automation is off", async () => {
    const t = setup();
    await t.fire("1");
    await t.fire("2");
    t.automation.status = "disabled";
    await t.drain();
    expect(t.byStatus("cancelled")).toHaveLength(1);
    expect(t.byStatus("cancelled")[0]?.errorMessage).toContain("turned off");
  });

  it("fails a waiting run whose service account was deleted meanwhile", async () => {
    const t = setup();
    await t.fire("1");
    await t.fire("2");
    await t.endActive();
    t.deps.resolveRunAsAccess = async () => undefined;
    await t.drain();
    expect(t.byStatus("failed").map((r) => r.triggerPayload)).toEqual([{ id: "2" }]);
    expect(t.record.calls).toEqual([]);
  });

  it("asks for no job when nothing waits", async () => {
    const t = setup();
    await t.deps.requestQueueDrain?.({ automationId: "auto-1" });
    expect(t.drainJobs()).toEqual([]);
  });
});

describe("the queue limit", () => {
  const full = ({ bucket, automation }: { bucket: number; automation: number }) => ({
    countQueuedRuns: async (_id: string, contextKey?: string | null) =>
      contextKey === undefined ? automation : bucket,
  });

  it("holds per concurrency bucket", async () => {
    const reason = await queueFullReason({
      runStore: full({ bucket: QUEUE_LIMIT, automation: QUEUE_LIMIT }),
      automationId: "a",
      scopeKey: "system",
    });
    expect(reason).toContain("same system or incident");
  });

  it("holds over all context keys of one automation", async () => {
    const reason = await queueFullReason({
      runStore: full({ bucket: 0, automation: AUTOMATION_QUEUE_LIMIT }),
      automationId: "a",
      scopeKey: "system",
    });
    expect(reason).toContain("of this automation");
  });

  it("takes a run below both limits", async () => {
    const reason = await queueFullReason({
      runStore: full({ bucket: QUEUE_LIMIT - 1, automation: 5 }),
      automationId: "a",
      scopeKey: "system",
    });
    expect(reason).toBeUndefined();
  });
});
