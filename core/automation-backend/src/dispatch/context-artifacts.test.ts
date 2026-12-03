/**
 * Earlier-run artifacts: `artifacts.<actionId>.*` is pre-seeded at run start
 * with what each action produced for the SAME context key in an earlier run,
 * so a lifecycle automation (open on create, update/close later) can reference
 * the incident the first run opened without searching for it.
 */
import { describe, expect, it } from "bun:test";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { createActionRegistry } from "../action-registry";
import { dispatchTrigger } from "./engine";
import { seedContextArtifacts } from "./scope";
import {
  makeDispatchDeps,
  makeRecordingAction,
  testPlugin,
} from "./test-fixtures";
import type { LoadedAutomation } from "./types";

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
