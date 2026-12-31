import { describe, expect, test } from "bun:test";
import { useTestScriptSandbox } from "@checkstack/test-utils-backend";
import { defaultEsmScriptRunner } from "@checkstack/backend-api/sandbox";
import type { HealthCheckScriptContext } from "@checkstack/sdk/healthcheck";
import { SDK_EDITOR_BUNDLE_DTS } from "@checkstack/sdk/editor-bundle";
import { resolveScriptContext } from "@checkstack/ai-backend-api";
import {
  HEALTHCHECK_SCRIPT_CONTEXTS,
  HEALTHCHECK_SHELL_ENV,
} from "./healthcheck-script-tools";

useTestScriptSandbox();

const byId = (id: string) => {
  const definition = HEALTHCHECK_SCRIPT_CONTEXTS.find((c) => c.id === id);
  if (!definition) throw new Error(`no context ${id}`);
  return definition;
};

describe("health-check script contexts (contributed to the AI platform)", () => {
  test("healthcheck-script extracts the healthcheck SDK module and helper", () => {
    const resolved = resolveScriptContext({
      definition: byId("healthcheck-script"),
      bundle: SDK_EDITOR_BUNDLE_DTS,
    });
    expect(resolved.language).toBe("typescript");
    expect(resolved.sdkModule).toBe("@checkstack/sdk/healthcheck");
    expect(resolved.helper).toBe("defineHealthCheck");
    expect(resolved.declarations).toContain("HealthCheckScriptResult");
    expect(resolved.declarations).not.toContain("defineIntegration");
    expect(resolved.allowsManagedPackages).toBe(true);
    expect(resolved.starterExample).toContain("defineHealthCheck");
  });

  test("the script starter runs against a real run context", async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response("ok") });
    try {
      const context: HealthCheckScriptContext = {
        config: {},
        check: { id: "c-1", name: "API", intervalSeconds: 60 },
        system: { id: "s-1", name: "API", metadata: {} },
        environment: {
          id: "e-1",
          name: "Test",
          fields: { baseUrl: `http://localhost:${server.port}` },
        },
      };
      const result = await defaultEsmScriptRunner.run({
        script: byId("healthcheck-script").starterExample,
        context,
        timeoutMs: 20_000,
        helperModuleName: "@checkstack/sdk/healthcheck",
        helperFunctionName: "defineHealthCheck",
      });
      expect(result.error).toBeUndefined();
      expect(result.result).toEqual({ success: true, message: "HTTP 200" });
    } finally {
      await server.stop(true);
    }
  }, 30_000);

  test("the shell starter needs nothing but a POSIX sh", () => {
    expect(byId("healthcheck-shell").starterExample).not.toMatch(/bash|pipefail/);
  });

  test("healthcheck-shell exposes the env table and no SDK module", () => {
    const resolved = resolveScriptContext({
      definition: byId("healthcheck-shell"),
      bundle: SDK_EDITOR_BUNDLE_DTS,
    });
    expect(resolved.language).toBe("shell");
    expect(resolved.sdkModule).toBeUndefined();
    expect(resolved.shellEnv).toBe(HEALTHCHECK_SHELL_ENV);
    expect(resolved.declarations).toContain("CHECKSTACK_CHECK_ID");
    expect(resolved.allowsManagedPackages).toBe(false);
  });
});
