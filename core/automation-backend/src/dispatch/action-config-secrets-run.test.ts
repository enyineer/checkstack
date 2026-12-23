/**
 * Run-time resolution of action-config `secret()` fields: the dispatch engine
 * (including nested composite steps) and "Test this step" resolve markers and
 * `${{ secrets.NAME }}` references right before execute, feed the values into
 * the run's mask set, fail the step on an unresolvable reference, and never
 * echo a value in a step-test result.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { coreServices, type ServiceRef } from "@checkstack/backend-api";
import { Versioned, secret } from "@checkstack/common";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";
import { createActionRegistry } from "../action-registry";
import { defineAction, type DefinedActionOf } from "@checkstack/automation-backend-api";
import { prepareDefinitionSecrets } from "../action-config-secrets";
import { runStepTest } from "../step-test";
import { dispatchTrigger } from "./engine";
import { createRunSecretRegistry } from "./run-secret-registry";
import { makeDispatchDeps, testPlugin } from "./test-fixtures";
import type { LoadedAutomation } from "./types";

interface HookConfig {
  url: string;
  token?: string;
}

const hookSchema = z.object({
  url: z.string().max(100).describe("URL"),
  token: secret({ id: "token" }).max(100).optional().describe("Token"),
});

function createHookAction(): {
  definition: DefinedActionOf<HookConfig, never>;
  sent: HookConfig[];
} {
  const sent: HookConfig[] = [];
  return {
    sent,
    definition: defineAction({ category: "Test",
      id: "hook",
      label: "Hook",
      config: new Versioned({ version: 1, schema: hookSchema }),
      execute: async ({ config }) => {
        sent.push(config);
        // A receiver that echoes the credential back in its error.
        return { ok: false, error: `rejected token ${config.token}` };
      },
      dryRun: async ({ config }) => ({
        ok: true,
        dryRun: {
          summary: `Would send with ${config.token}`,
          payload: { authorization: `Bearer ${config.token}` },
        },
      }),
    }),
  };
}

function createInternalStore(): InternalSecretsService {
  const values = new Map<string, string>();
  return {
    async set({ parts, value }) {
      values.set(parts.join(":"), value);
    },
    async get({ parts }) {
      return values.get(parts.join(":"));
    },
    async delete({ parts }) {
      values.delete(parts.join(":"));
    },
  };
}

const NAMED: Record<string, string> = { HOOK_TOKEN: "named-secret-value" };

function secretsService(internal: InternalSecretsService) {
  return {
    internal,
    resolver: {
      resolveSecret: async ({ name }: { name: string }) => NAMED[name] ?? "",
      resolveBySchema: async () => {
        throw new Error("unused");
      },
      resolveForRun: async ({ secretEnv }: { secretEnv: Record<string, string> }) => {
        const env: Record<string, string> = {};
        for (const [key, template] of Object.entries(secretEnv)) {
          env[key] = template.replaceAll(
            /\$\{\{\s*secrets\.([a-zA-Z0-9_-]+)\s*\}\}/g,
            (_m, name: string) => {
              const value = NAMED[name];
              if (value === undefined) {
                throw new Error(`Required secret not available: ${name}`);
              }
              return value;
            },
          );
        }
        return {
          env,
          masking: { size: 0, maskText: (t: string) => t, maskDeep: (v: unknown) => v },
        };
      },
    },
  };
}

function setup() {
  const actions = createActionRegistry();
  const hook = createHookAction();
  actions.register(hook.definition, testPlugin);
  const internal = createInternalStore();
  const harness = makeDispatchDeps({ actions });
  const registry = createRunSecretRegistry();
  // Spy on what the engine registers into the run's mask set.
  const registered: string[] = [];
  harness.deps.secretRegistry = {
    ...registry,
    register: (runId, values) => {
      registered.push(...values);
      registry.register(runId, values);
    },
  };
  const service = secretsService(internal);
  harness.deps.getService = async <T,>(ref: ServiceRef<T>): Promise<T> => {
    if (ref.id === coreServices.secrets.id) return service as unknown as T;
    throw new Error(`unexpected service ${ref.id}`);
  };
  return { ...harness, hook, internal, registered, registry };
}

async function storedAutomation({
  internal,
  actions,
}: {
  internal: InternalSecretsService;
  actions: unknown[];
}): Promise<LoadedAutomation> {
  const definition = AutomationDefinitionSchema.parse({
    name: "Secrets",
    triggers: [{ event: "test.event" }],
    conditions: [],
    actions,
  });
  const prepared = await prepareDefinitionSecrets({
    automationId: "auto-1",
    definition,
    stored: undefined,
    getActionSchema: (id) => (id === "test.hook" ? hookSchema : undefined),
    internalSecrets: internal,
  });
  return {
    id: "auto-1",
    name: "Secrets",
    status: "enabled",
    definition: prepared.definition,
    runAs: "app-test",
  };
}

const fire = (deps: ReturnType<typeof setup>["deps"], automation: LoadedAutomation) =>
  dispatchTrigger(deps, {
    automation,
    triggerId: "t",
    triggerEventId: "test.event",
    payload: {},
    contextKey: null,
  });

describe("action-config secrets at run time", () => {
  it("resolves an extracted inline value and adds it to the run's mask set", async () => {
    const env = setup();
    const automation = await storedAutomation({
      internal: env.internal,
      actions: [{ action: "test.hook", config: { url: "u", token: "inline-secret-1" } }],
    });
    await fire(env.deps, automation);
    expect(env.hook.sent[0]?.token).toBe("inline-secret-1");
    // Registered BEFORE execute, so the run store masks the echoed error
    // (the store-side masking itself is pinned by run-state-masking tests).
    expect(env.registered).toContain("inline-secret-1");
  });

  it("resolves a ${{ secrets.NAME }} reference (never sends the reference text)", async () => {
    const env = setup();
    const automation = await storedAutomation({
      internal: env.internal,
      actions: [{ action: "test.hook", config: { url: "u", token: "${{ secrets.HOOK_TOKEN }}" } }],
    });
    await fire(env.deps, automation);
    expect(env.hook.sent[0]?.token).toBe("named-secret-value");
    expect(env.registered).toContain("named-secret-value");
  });

  it("fails the step with a clear error when a reference cannot resolve", async () => {
    const env = setup();
    const automation = await storedAutomation({
      internal: env.internal,
      actions: [{ action: "test.hook", config: { url: "u", token: "${{ secrets.NOPE }}" } }],
    });
    const result = await fire(env.deps, automation);
    expect(result.status).toBe("failed");
    expect(env.hook.sent).toHaveLength(0);
    expect(env.runs.steps[0]?.errorMessage).toContain("NOPE");
  });

  it("resolves secrets of a step nested in a composite action", async () => {
    const env = setup();
    const automation = await storedAutomation({
      internal: env.internal,
      actions: [
        {
          parallel: [
            {
              sequence: [{ action: "test.hook", config: { url: "u", token: "nested-secret" } }],
            },
          ],
        },
      ],
    });
    await fire(env.deps, automation);
    expect(env.hook.sent[0]?.token).toBe("nested-secret");
    expect(env.registered).toContain("nested-secret");
  });

  it("keeps a legacy literal (not yet backfilled) working", async () => {
    const env = setup();
    const automation: LoadedAutomation = {
      id: "auto-1",
      name: "Legacy",
      status: "enabled",
      runAs: "app-test",
      definition: AutomationDefinitionSchema.parse({
        name: "Legacy",
        triggers: [{ event: "test.event" }],
        conditions: [],
        actions: [{ action: "test.hook", config: { url: "u", token: "legacy-literal" } }],
      }),
    };
    await fire(env.deps, automation);
    expect(env.hook.sent[0]?.token).toBe("legacy-literal");
    expect(env.registered).toContain("legacy-literal");
  });
});

describe("action-config secrets in Test this step", () => {
  const context = { trigger: { event: "test.event", payload: {} }, artifacts: {}, var: {} };

  it("a dry run uses the resolved value but never shows it", async () => {
    const env = setup();
    const automation = await storedAutomation({
      internal: env.internal,
      actions: [{ action: "test.hook", config: { url: "u", token: "dry-run-secret" } }],
    });
    const config = automation.definition.actions[0] as { config: Record<string, unknown> };
    const result = await runStepTest({
      deps: env.deps,
      logger: env.deps.logger,
      automation: { id: "auto-1", runAs: "app-test" },
      action: { action: "test.hook", config: config.config },
      context,
      mode: "dryRun",
      confirm: false,
    });
    expect(result.success).toBe(true);
    expect(JSON.stringify(result)).not.toContain("dry-run-secret");
    expect(result.message).toContain("****");
  });

  it("an execute failure echoing the value is masked, and a typed value is redacted in the preview", async () => {
    const env = setup();
    const result = await runStepTest({
      deps: env.deps,
      logger: env.deps.logger,
      automation: { id: "auto-1", runAs: "app-test" },
      action: { action: "test.hook", config: { url: "u", token: "typed-secret-value" } },
      context,
      mode: "execute",
      confirm: true,
    });
    expect(env.hook.sent[0]?.token).toBe("typed-secret-value");
    expect(result.success).toBe(false);
    expect(JSON.stringify(result)).not.toContain("typed-secret-value");
    expect(result.renderedConfig?.token).toBe("[redacted]");
  });

  it("an unresolvable reference fails the test without running it", async () => {
    const env = setup();
    const result = await runStepTest({
      deps: env.deps,
      logger: env.deps.logger,
      automation: { id: "auto-1", runAs: "app-test" },
      action: { action: "test.hook", config: { url: "u", token: "${{ secrets.NOPE }}" } },
      context,
      mode: "dryRun",
      confirm: false,
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("NOPE");
    expect(env.hook.sent).toHaveLength(0);
  });
});
