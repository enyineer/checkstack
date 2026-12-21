/**
 * `find_artifact` / `close_artifact` end to end through the engine: identity
 * keys on produced artifacts, finding the newest open one by key, binding it
 * for later steps, closing it, and cross-automation reads gated by the run-as
 * account's read scope.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { EMPTY_READ_SCOPE, entityKind } from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  FindArtifactStepResultSchema,
  CloseArtifactStepResultSchema,
} from "@checkstack/automation-common";
import { createActionRegistry } from "../action-registry";
import { createArtifactTypeRegistry } from "../artifact-type-registry";
import { defineAction } from "@checkstack/automation-backend-api";
import { dispatchTrigger } from "./engine";
import {
  makeDispatchDeps,
  makeRecordingAction,
  recordedArtifactType,
  testPlugin,
} from "./test-fixtures";
import type { LoadedAutomation } from "./types";

function automation(id: string, actions: unknown[]): LoadedAutomation {
  const definition = AutomationDefinitionSchema.parse({
    name: id,
    triggers: [{ event: "test.event", id: "t" }],
    actions,
    mode: "parallel",
  });
  return { id, name: id, status: "enabled", definition, runAs: "app" };
}

/** An action producing `test.recorded` under an explicit key. */
const keyedAction = defineAction({ category: "Test",
  id: "keyed",
  label: "Keyed",
  config: new Versioned({
    version: 1,
    schema: z.object({
      value: z.string().max(100).describe("Value"),
      key: z.string().max(100).describe("Key"),
    }),
  }),
  produces: recordedArtifactType,
  execute: async (ctx) => ({
    success: true,
    artifact: { recorded: ctx.config.value },
    artifactKey: ctx.config.key,
  }),
});

function setup() {
  const actions = createActionRegistry();
  const rec = makeRecordingAction({ produces: true });
  actions.register(rec.definition, testPlugin);
  actions.register(keyedAction, testPlugin);
  const env = makeDispatchDeps({ actions });
  const fire = (args: {
    automation: LoadedAutomation;
    payload?: Record<string, unknown>;
    contextKey?: string;
    subject?: string[];
  }) =>
    dispatchTrigger(env.deps, {
      // The test trigger is about no system: a leading set_subject step
      // makes the run about `subject`.
      automation: args.subject
        ? {
            ...args.automation,
            definition: AutomationDefinitionSchema.parse({
              ...args.automation.definition,
              actions: [
                { set_subject: { systems: args.subject } },
                ...args.automation.definition.actions,
              ],
            }),
          }
        : args.automation,
      triggerId: "t",
      triggerEventId: "test.event",
      payload: args.payload ?? {},
      contextKey: args.contextKey ?? null,
    });
  const stepResult = (actionId: string) =>
    env.runs.steps.filter((s) => s.actionId === actionId).at(-1);
  return { ...env, rec, fire, stepResult };
}

const opener = (value: string) => ({
  id: "opener",
  action: "test.record",
  config: { value },
});

const finder = (find: Record<string, unknown>) => ({
  id: "found",
  find_artifact: { type: "test.recorded", ...find },
});

describe("artifact identity", () => {
  it("keys an artifact by the single subject system, else the context key, else the action's key", async () => {
    const { fire, artifacts } = setup();
    await fire({ automation: automation("auto-1", [opener("a")]), subject: ["sys-1"], contextKey: "c-1" });
    await fire({ automation: automation("auto-1", [opener("b")]), subject: ["s1", "s2"], contextKey: "c-2" });
    await fire({ automation: automation("auto-1", [opener("c")]) });
    await fire({
      automation: automation("auto-1", [
        { id: "k", action: "test.keyed", config: { value: "d", key: "OPS-9" } },
      ]),
      subject: ["sys-1"],
    });
    expect(artifacts.artifacts.map((a) => a.key)).toEqual(["sys-1", "c-2", null, "OPS-9"]);
  });
});

describe("find_artifact", () => {
  it("finds the newest open artifact for this run's system and binds it for later steps", async () => {
    const { fire, rec, stepResult, runs } = setup();
    await fire({ automation: automation("auto-1", [opener("first")]), subject: ["sys-1"] });
    await fire({ automation: automation("auto-1", [opener("second")]), subject: ["sys-1"] });
    await fire({ automation: automation("auto-1", [opener("other system")]), subject: ["sys-2"] });

    const result = await fire({
      automation: automation("auto-1", [
        finder({ key: "subject" }),
        { id: "use", action: "test.record", config: { value: "using {{ artifacts.found.recorded.recorded }}" } },
      ]),
      subject: ["sys-1"],
    });
    expect(runs.steps.filter((s) => s.status === "failed").map((s) => s.errorMessage)).toEqual([]);
    expect(result.status).toBe("success");
    expect(rec.calls.at(-1)?.value).toBe("using second");
    const find = FindArtifactStepResultSchema.parse(stepResult("found")?.resultPayload?.find);
    expect(find.search).toMatchObject({
      type: "test.recorded",
      source: "this automation",
      keys: ["sys-1"],
      state: "open",
    });
    expect(find.match?.key).toBe("sys-1");
    expect(find.boundTo).toBe("artifacts.found.recorded");
  });

  it("matches a key template, and binds nothing (success) when nothing matches", async () => {
    const { fire, rec, stepResult } = setup();
    await fire({ automation: automation("auto-1", [opener("x")]), contextKey: "issue:OPS-1" });
    const later = automation("auto-1", [
      finder({ key: "issue:{{ trigger.payload.key }}" }),
      {
        choose: [
          {
            when: "artifacts.found.recorded",
            sequence: [{ id: "use", action: "test.record", config: { value: "found {{ artifacts.found.recorded.recorded }}" } }],
          },
        ],
        else: [{ id: "none", action: "test.record", config: { value: "none" } }],
      },
    ]);
    expect((await fire({ automation: later, payload: { key: "OPS-1" } })).status).toBe("success");
    expect((await fire({ automation: later, payload: { key: "OPS-2" } })).status).toBe("success");
    expect(rec.calls.slice(-2).map((c) => c.value)).toEqual(["found x", "none"]);
    const miss = FindArtifactStepResultSchema.parse(stepResult("found")?.resultPayload?.find);
    expect(miss.match).toBeNull();
  });

  it("only searches this automation by default", async () => {
    const { fire, stepResult } = setup();
    await fire({ automation: automation("auto-other", [opener("theirs")]), subject: ["sys-1"] });
    await fire({ automation: automation("auto-1", [finder({ key: "subject" })]), subject: ["sys-1"] });
    expect(
      FindArtifactStepResultSchema.parse(stepResult("found")?.resultPayload?.find).match,
    ).toBeNull();
  });

  it("reads another automation only within the run-as account's read scope", async () => {
    const env = setup();
    await env.fire({ automation: automation("auto-team", [opener("team")]), subject: ["sys-1"] });
    await env.fire({ automation: automation("auto-hidden", [opener("hidden")]), subject: ["sys-1"] });
    env.deps.artifactReadScopeFor = async () => ({ kind: "ids", ids: ["auto-team"] });

    await env.fire({
      automation: automation("auto-1", [finder({ key: "subject", from: "any_automation" })]),
      subject: ["sys-1"],
    });
    const any = FindArtifactStepResultSchema.parse(env.stepResult("found")?.resultPayload?.find);
    expect(any.match?.automationId).toBe("auto-team");

    const denied = await env.fire({
      automation: automation("auto-1", [finder({ key: "subject", from: "auto-hidden" })]),
      subject: ["sys-1"],
    });
    expect(denied.status).toBe("failed");
    expect(env.stepResult("found")?.errorMessage).toContain("cannot read automation");
  });

  it("fails closed for cross-automation reads when no read scope is wired", async () => {
    const env = setup();
    await env.fire({ automation: automation("auto-team", [opener("team")]), subject: ["sys-1"] });
    env.deps.artifactReadScopeFor = async () => EMPTY_READ_SCOPE;
    await env.fire({
      automation: automation("auto-1", [finder({ key: "subject", from: "any_automation" })]),
      subject: ["sys-1"],
    });
    expect(
      FindArtifactStepResultSchema.parse(env.stepResult("found")?.resultPayload?.find).match,
    ).toBeNull();
  });

  it("fails the step for an unknown artifact type", async () => {
    const { fire, stepResult } = setup();
    const result = await fire({
      automation: automation("auto-1", [{ id: "found", find_artifact: { type: "nope.missing" } }]),
    });
    expect(result.status).toBe("failed");
    expect(stepResult("found")?.errorMessage).toContain("not registered");
  });

  it("feeds set_subject with the found artifact's systems", async () => {
    // A system-bearing artifact: the recorded value is a system reference.
    const { fire, artifacts } = setup();
    await fire({ automation: automation("auto-1", [opener("x")]), contextKey: "k" });
    const result = await fire({
      automation: automation("auto-1", [
        finder({ key: "k" }),
        { set_subject: { systems: ["{{ artifacts.found.recorded.recorded }}"] } },
        opener("after"),
      ]),
    });
    expect(result.status).toBe("success");
    // The artifact produced after set_subject is keyed by the adopted system.
    expect(artifacts.artifacts.at(-1)?.key).toBe("x");
  });
});

describe("close_artifact", () => {
  it("closes the found artifact so later finds for open ones skip it", async () => {
    const { fire, stepResult, artifacts } = setup();
    await fire({ automation: automation("auto-1", [opener("issue")]), subject: ["sys-1"] });
    const closeRun = automation("auto-1", [
      finder({ key: "subject" }),
      { id: "close", close_artifact: { artifact: "{{ artifacts.found.recorded }}" } },
    ]);
    await fire({ automation: closeRun, subject: ["sys-1"] });
    const closed = CloseArtifactStepResultSchema.parse(stepResult("close")?.resultPayload?.close);
    expect(closed).toMatchObject({ artifactId: artifacts.artifacts[0]?.id, closed: true });
    expect(artifacts.artifacts[0]?.closedAt).not.toBeNull();

    // Nothing open is left: the next run finds nothing and closes nothing.
    await fire({ automation: closeRun, subject: ["sys-1"] });
    const again = CloseArtifactStepResultSchema.parse(stepResult("close")?.resultPayload?.close);
    expect(again.closed).toBe(false);
    expect(again.reason).toBeDefined();
  });

  it("closes what a producing step of the same run made", async () => {
    const { fire, artifacts } = setup();
    await fire({
      automation: automation("auto-1", [
        opener("made"),
        { close_artifact: { artifact: "{{ artifacts.opener.recorded }}" } },
      ]),
    });
    expect(artifacts.artifacts[0]?.closedAt).not.toBeNull();
  });

  it("never closes another automation's artifact", async () => {
    const env = setup();
    await env.fire({ automation: automation("auto-team", [opener("team")]), subject: ["sys-1"] });
    env.deps.artifactReadScopeFor = async () => ({ kind: "all", except: [] });
    await env.fire({
      automation: automation("auto-1", [
        finder({ key: "subject", from: "any_automation" }),
        { id: "close", close_artifact: { artifact: "{{ artifacts.found.recorded }}" } },
      ]),
      subject: ["sys-1"],
    });
    const result = CloseArtifactStepResultSchema.parse(env.stepResult("close")?.resultPayload?.close);
    expect(result.closed).toBe(false);
    expect(env.artifacts.artifacts[0]?.closedAt).toBeNull();
  });
});

describe("lifecycle artifacts at record time", () => {
  /** `test.recorded` with a lifecycle on a fake `ticket` entity kind. */
  function lifecycleSetup(states: Record<string, Record<string, unknown>>) {
    const actions = createActionRegistry();
    const rec = makeRecordingAction({ produces: true });
    actions.register(rec.definition, testPlugin);
    const artifactTypes = createArtifactTypeRegistry();
    artifactTypes.register(
      {
        ...recordedArtifactType,
        lifecycle: {
          entityKind: entityKind("ticket"),
          idField: "recorded",
          description: "when the ticket is done",
          isClosed: (state) => state === null || state.status === "done",
        },
      },
      testPlugin,
    );
    const env = makeDispatchDeps({
      actions,
      artifactTypes,
      entityResolverFor: (kind) =>
        kind === "ticket"
          ? async (ids) => Object.fromEntries(ids.filter((id) => states[id]).map((id) => [id, states[id]!]))
          : undefined,
    });
    const fire = (value: string) =>
      dispatchTrigger(env.deps, {
        automation: automation("auto-1", [opener(value)]),
        triggerId: "t",
        triggerEventId: "test.event",
        payload: {},
        contextKey: null,
      });
    return { ...env, fire };
  }

  it("marks the artifact and keeps it open while the entity is open or not readable yet", async () => {
    const { fire, artifacts } = lifecycleSetup({ "T-1": { status: "open" } });
    await fire("T-1");
    // Missing right after creation: a read lag, not a deletion.
    await fire("T-missing");
    expect(artifacts.artifacts.map((a) => [a.lifecycleEntity, a.closedAt])).toEqual([
      ["ticket:T-1", null],
      ["ticket:T-missing", null],
    ]);
  });

  it("closes it at once when the entity already finished", async () => {
    const { fire, artifacts } = lifecycleSetup({ "T-2": { status: "done" } });
    await fire("T-2");
    expect(artifacts.artifacts[0]?.closedAt).not.toBeNull();
  });
});
