/**
 * Earlier-run artifacts: `artifacts.<actionId>.*` is pre-seeded at run start
 * with what each action produced for the SAME context key in an earlier run,
 * so a lifecycle automation (open on create, update/close later) can reference
 * the incident the first run opened without searching for it.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import type { ActionDefinition } from "@checkstack/automation-backend-api";
import { createActionRegistry } from "../action-registry";
import { dispatchTrigger } from "./engine";
import { seedContextArtifacts } from "./scope";
import {
  makeDispatchDeps,
  makeRecordingAction,
  recordedArtifactType,
  testPlugin,
} from "./test-fixtures";
import type { LoadedAutomation } from "./types";
import { defineAction } from "@checkstack/automation-backend-api";

/**
 * One automation, two triggers: `opened` produces an artifact (action id
 * `opener`); `closed` records a template referencing that artifact.
 */
function lifecycleAutomation(): LoadedAutomation {
  const definition = AutomationDefinitionSchema.parse({
    name: "Lifecycle",
    triggers: [
      { event: "test.opened", id: "opened" },
      { event: "test.closed", id: "closed" },
    ],
    actions: [
      {
        choose: [
          {
            when: "trigger.id == 'opened'",
            sequence: [
              {
                id: "opener",
                action: "test.record",
                config: { value: "INC-{{ trigger.payload.key }}{{ trigger.payload.suffix }}" },
              },
            ],
          },
          {
            when: "trigger.id == 'closed' && artifacts.opener.recorded.recorded",
            sequence: [
              {
                id: "closer",
                action: "test.record",
                config: { value: "closing {{ artifacts.opener.recorded.recorded }}" },
              },
            ],
          },
        ],
        else: [{ id: "noop", action: "test.record", config: { value: "nothing to close" } }],
      },
    ],
    mode: "queued",
    concurrency_scope: "context_key",
  });
  return { id: "auto-1", name: "Lifecycle", status: "enabled", definition, runAs: "app" };
}

function setup() {
  const actions = createActionRegistry();
  const rec = makeRecordingAction({ produces: true });
  actions.register(rec.definition, testPlugin);
  const { deps, artifacts } = makeDispatchDeps({ actions });
  const fire = (args: { trigger: "opened" | "closed"; key: string; suffix?: string }) =>
    dispatchTrigger(deps, {
      automation: lifecycleAutomation(),
      triggerId: args.trigger,
      triggerEventId: `test.${args.trigger}`,
      payload: { key: args.key, suffix: args.suffix ?? "" },
      contextKey: `issue:${args.key}`,
    });
  return { deps, artifacts, rec, fire };
}

describe("earlier-run artifacts (same context key)", () => {
  it("lets a later run reference what an earlier run produced for the same context", async () => {
    const { rec, fire } = setup();
    await fire({ trigger: "opened", key: "OPS-1" });
    const result = await fire({ trigger: "closed", key: "OPS-1" });

    expect(result.status).toBe("success");
    expect(rec.calls.map((c) => c.value)).toEqual(["INC-OPS-1", "closing INC-OPS-1"]);
  });

  it("never leaks artifacts between different context keys", async () => {
    const { rec, fire } = setup();
    await fire({ trigger: "opened", key: "OPS-1" });
    await fire({ trigger: "closed", key: "OPS-2" });

    expect(rec.calls.map((c) => c.value)).toEqual(["INC-OPS-1", "nothing to close"]);
  });

  it("uses the newest artifact when an action produced several times", async () => {
    const { rec, fire } = setup();
    await fire({ trigger: "opened", key: "OPS-1", suffix: "-a" });
    await fire({ trigger: "opened", key: "OPS-1", suffix: "-b" });
    const result = await fire({ trigger: "closed", key: "OPS-1" });
    expect(result.status).toBe("success");
    expect(rec.calls.at(-1)?.value).toBe("closing INC-OPS-1-b");
  });

  it("seeds nothing for a run without a context key", async () => {
    const { deps, artifacts } = setup();
    await artifacts.store.record({
      automationId: "auto-1",
      runId: "r0",
      stepId: "s0",
      actionId: "opener",
      artifactType: "test.recorded",
      data: { recorded: "x" },
      contextKey: null,
      key: null,
      lifecycleEntity: null,
    });
    const scope: Record<string, unknown> = { artifacts: {} };
    await seedContextArtifacts({ scope, deps, automationId: "auto-1", contextKey: null });
    expect(scope.artifacts).toEqual({});
  });

  it("fails open when the lookup throws", async () => {
    const { deps } = setup();
    const scope: Record<string, unknown> = { artifacts: {} };
    await seedContextArtifacts({
      scope,
      deps: {
        ...deps,
        artifactStore: {
          ...deps.artifactStore,
          findLatestPerAction: async () => {
            throw new Error("db down");
          },
        },
      },
      automationId: "auto-1",
      contextKey: "issue:OPS-1",
    });
    expect(scope.artifacts).toEqual({});
  });
});

/**
 * `consumes` correlation: with a context key the newest artifact of that
 * context key (any run) is handed over; without one only THIS run's artifacts
 * are, so an unrelated earlier firing's artifact never leaks in.
 */
describe("consumed artifacts (consumes)", () => {
  function consumingSetup() {
    const actions = createActionRegistry();
    const rec = makeRecordingAction({ produces: true });
    actions.register(rec.definition, testPlugin);
    const consumed: Array<Record<string, unknown>> = [];
    const consumer = defineAction({ category: "Test",
      id: "consume",
      label: "Consume",
      config: new Versioned({ version: 1, schema: z.object({}) }),
      consumes: [recordedArtifactType],
      execute: async (ctx) => {
        consumed.push(ctx.consumedArtifacts);
        return { success: true };
      },
    });
    actions.register(consumer, testPlugin);
    const { deps } = makeDispatchDeps({ actions });
    const automation = (): LoadedAutomation => {
      const definition = AutomationDefinitionSchema.parse({
        name: "Consume",
        triggers: [
          { event: "test.produce", id: "produce" },
          { event: "test.read", id: "read" },
          { event: "test.both", id: "both" },
        ],
        actions: [
          {
            choose: [
              {
                when: "trigger.id == 'produce' || trigger.id == 'both'",
                sequence: [
                  {
                    id: "producer",
                    action: "test.record",
                    config: { value: "{{ trigger.payload.value }}" },
                  },
                ],
              },
            ],
          },
          { action: "test.consume", config: {} },
        ],
        mode: "queued",
      });
      return { id: "auto-1", name: "Consume", status: "enabled", definition, runAs: "app" };
    };
    const fire = (args: {
      trigger: "produce" | "read" | "both";
      value?: string;
      contextKey: string | null;
    }) =>
      dispatchTrigger(deps, {
        automation: automation(),
        triggerId: args.trigger,
        triggerEventId: `test.${args.trigger}`,
        payload: { value: args.value ?? "" },
        contextKey: args.contextKey,
      });
    return { fire, consumed };
  }

  it("without a context key, never hands over an earlier run's artifact", async () => {
    const { fire, consumed } = consumingSetup();
    await fire({ trigger: "produce", value: "INC-1", contextKey: null });
    await fire({ trigger: "read", contextKey: null });
    // The producing run itself saw its own artifact; the later run saw none.
    expect(consumed).toEqual([{ recorded: { recorded: "INC-1" } }, {}]);
  });

  it("without a context key, hands over the artifact this run produced", async () => {
    const { fire, consumed } = consumingSetup();
    await fire({ trigger: "produce", value: "OLD", contextKey: null });
    await fire({ trigger: "both", value: "NEW", contextKey: null });
    expect(consumed.at(-1)).toEqual({ recorded: { recorded: "NEW" } });
  });

  it("with a context key, hands over the newest artifact of that key from an earlier run", async () => {
    const { fire, consumed } = consumingSetup();
    await fire({ trigger: "produce", value: "INC-A", contextKey: "issue:A" });
    await fire({ trigger: "produce", value: "INC-B", contextKey: "issue:B" });
    await fire({ trigger: "read", contextKey: "issue:A" });
    expect(consumed.at(-1)).toEqual({ recorded: { recorded: "INC-A" } });
  });
});
