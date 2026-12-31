import { describe, expect, test } from "bun:test";
import { useTestScriptSandbox } from "@checkstack/test-utils-backend";
import {
  defaultEsmScriptRunner,
  defaultShellScriptRunner,
} from "@checkstack/backend-api/sandbox";
import { SDK_EDITOR_BUNDLE_DTS } from "@checkstack/sdk/editor-bundle";
import { resolveScriptContext } from "@checkstack/ai-backend-api";
import {
  AUTOMATION_SCRIPT_CONTEXTS,
  AUTOMATION_SHELL_ENV,
} from "./automation-script-tools";
import { buildScriptContext } from "../script-test";
import { flattenScopeToShellEnv } from "../script-test-shell-env";

useTestScriptSandbox();

const byId = (id: string) => {
  const definition = AUTOMATION_SCRIPT_CONTEXTS.find((c) => c.id === id);
  if (!definition) throw new Error(`no context ${id}`);
  return definition;
};

describe("automation script contexts (contributed to the AI platform)", () => {
  test("automation-action-script extracts the integration SDK module and helper", () => {
    const resolved = resolveScriptContext({
      definition: byId("automation-action-script"),
      bundle: SDK_EDITOR_BUNDLE_DTS,
    });
    expect(resolved.sdkModule).toBe("@checkstack/sdk/integration");
    expect(resolved.helper).toBe("defineIntegration");
    expect(resolved.declarations).toContain("IntegrationScriptContext");
    expect(resolved.declarations).not.toContain("defineHealthCheck");
  });

  test("automation-action-shell returns the automation env table", () => {
    const resolved = resolveScriptContext({
      definition: byId("automation-action-shell"),
      bundle: SDK_EDITOR_BUNDLE_DTS,
    });
    expect(resolved.language).toBe("shell");
    expect(resolved.shellEnv).toBe(AUTOMATION_SHELL_ENV);
    expect(resolved.declarations).toContain("CHECKSTACK_TRIGGER_EVENT");
  });

  // What the assistant is taught must run: the starters use the real context.
  const sample = {
    trigger: { event: "incident.created", payload: { incidentId: "i-1" } },
    artifacts: { ticket: { key: "OPS-1" } },
    var: { region: "eu" },
  };

  test("the script starter runs against a real run context", async () => {
    const result = await defaultEsmScriptRunner.run({
      script: byId("automation-action-script").starterExample,
      context: buildScriptContext(sample),
      timeoutMs: 20_000,
      helperModuleName: "@checkstack/sdk/integration",
      helperFunctionName: "defineIntegration",
    });
    expect(result.error).toBeUndefined();
    expect(result.result).toEqual({ id: "test-run" });
    expect(result.stdout).toContain("event incident.created");
  }, 30_000);

  test("the shell starter needs nothing but a POSIX sh", () => {
    expect(byId("automation-action-shell").starterExample).not.toMatch(/bash|pipefail/);
  });

  test("the shell starter prints the event", async () => {
    const result = await defaultShellScriptRunner.run({
      script: byId("automation-action-shell").starterExample,
      env: flattenScopeToShellEnv(sample),
      timeoutMs: 20_000,
    });
    expect(result.stdout).toContain("handling event incident.created");
  }, 30_000);

  test("every documented shell variable is one a run sets", () => {
    const names = Object.keys(flattenScopeToShellEnv(sample));
    for (const { name } of AUTOMATION_SHELL_ENV) {
      const prefix = name.split("<")[0] ?? name;
      expect(names.some((entry) => entry.startsWith(prefix)), name).toBe(true);
    }
  });
});
