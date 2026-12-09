import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import type { DispatchDeps } from "./dispatch/types";
import type { RegisteredAction } from "./action-types";
import { runStepTest } from "./step-test";

const schema = z.object({ message: z.string() });
let executed = 0;
let dryRuns = 0;

function action(over: Partial<RegisteredAction<{ message: string }>> = {}) {
  return {
    id: "say",
    qualifiedId: "t.say",
    ownerPluginId: "t",
    displayName: "Say",
    config: new Versioned({ version: 1, schema }),
    configJsonSchema: { properties: { message: { type: "string" } } },
    execute: async () => {
      executed++;
      return { success: true, artifact: { ok: true } };
    },
    ...over,
  } as unknown as RegisteredAction;
}

function deps(registered: RegisteredAction | undefined): DispatchDeps {
  return {
    filters: createDefaultFilterRegistry(),
    registries: { actions: { getAction: () => registered } },
    getService: async () => {
      throw new Error("unused");
    },
    rpcClientForApplication: async () => ({}) as never,
    resolveRunAsAccessRules: async () => [],
  } as unknown as DispatchDeps;
}

const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;
const context = {
  trigger: { event: "e", payload: { name: "db" } },
  artifacts: {},
  var: {},
};

const run = (over: { registered?: RegisteredAction; mode: "preview" | "dryRun" | "execute"; confirm?: boolean; runAs?: string | null }) =>
  runStepTest({
    deps: deps(over.registered ?? action()),
    logger,
    automation: { id: "a", runAs: over.runAs === undefined ? "app" : over.runAs },
    action: { action: "t.say", config: { message: "hi {{ trigger.payload.name }}" } },
    context,
    mode: over.mode,
    confirm: over.confirm ?? false,
  });

describe("runStepTest", () => {
  it("previews the rendered inputs and runs nothing", async () => {
    executed = 0;
    const result = await run({ mode: "preview" });
    expect(result.renderedConfig).toEqual({ message: "hi db" });
    expect(result.executed).toBe(false);
    expect(executed).toBe(0);
  });

  it("refuses to execute without confirmation and shows what would run", async () => {
    executed = 0;
    const result = await run({ mode: "execute" });
    expect(result.needsConfirmation).toBe(true);
    expect(result.renderedConfig).toEqual({ message: "hi db" });
    expect(executed).toBe(0);
  });

  it("executes after confirmation", async () => {
    executed = 0;
    const result = await run({ mode: "execute", confirm: true });
    expect(result.executed).toBe(true);
    expect(result.success).toBe(true);
    expect(executed).toBe(1);
  });

  it("uses the dry run when the action has one and never executes", async () => {
    executed = 0;
    dryRuns = 0;
    const registered = action({
      dryRun: async () => {
        dryRuns++;
        return { success: true };
      },
    });
    const result = await run({ mode: "dryRun", registered });
    expect(result.supportsDryRun).toBe(true);
    expect(result.success).toBe(true);
    expect(dryRuns).toBe(1);
    expect(executed).toBe(0);
  });

  it("explains that an action without a dry run cannot be dry run", async () => {
    const result = await run({ mode: "dryRun" });
    expect(result.supportsDryRun).toBe(false);
    expect(result.error).toContain("no dry run");
  });

  it("reports unknown actions, bad config and a missing service account", async () => {
    expect((await runStepTest({ ...{ deps: deps(undefined), logger, automation: { id: "a", runAs: "app" }, action: { action: "x.y", config: {} }, context, mode: "preview" as const, confirm: false } })).error).toContain("Unknown action");
    const bad = await runStepTest({
      deps: deps(action()),
      logger,
      automation: { id: "a", runAs: "app" },
      action: { action: "t.say", config: { message: 5 } },
      context,
      mode: "execute",
      confirm: true,
    });
    expect(bad.error).toContain("Config validation failed");
    expect((await run({ mode: "execute", confirm: true, runAs: null })).error).toContain("service account");
  });

  it("enforces the action's required access rules against the service account", async () => {
    const result = await run({
      mode: "execute",
      confirm: true,
      registered: action({ requiredAccessRules: ["x.manage"] }),
    });
    expect(result.error).toContain("missing access rule");
  });
});

describe("runStepTest dry-run report", () => {
  it("surfaces the dry run summary and payload and never executes", async () => {
    executed = 0;
    const registered = action({
      dryRun: async () => ({
        success: true,
        dryRun: { summary: "Would say hi", payload: { message: "hi" } },
      }),
    });
    const result = await run({ mode: "dryRun", registered });
    expect(result.dryRun).toEqual({ summary: "Would say hi", payload: { message: "hi" } });
    expect(result.message).toBe("Would say hi");
    expect(executed).toBe(0);
  });

  it("keeps the problems of a failing dry run", async () => {
    const registered = action({
      dryRun: async () => ({
        success: false,
        error: "Target missing.",
        dryRun: { summary: "This step would fail if it ran now.", payload: { problems: ["Target missing."] } },
      }),
    });
    const result = await run({ mode: "dryRun", registered });
    expect(result.success).toBe(false);
    expect(result.error).toBe("Target missing.");
    expect(result.dryRun?.payload).toEqual({ problems: ["Target missing."] });
  });
});
