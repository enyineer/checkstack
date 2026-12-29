import { describe, it, expect } from "bun:test";
import { useTestScriptSandbox } from "@checkstack/test-utils-backend";
import {
  InlineScriptCollector,
  type InlineScriptConfig,
  type InlineScriptExecutor,
} from "./inline-script-collector";
import type { ScriptTransportClient } from "./transport-client";

useTestScriptSandbox();

/**
 * Unit tests for the Inline Script Collector.
 *
 * The collector runs each script in a freshly-spawned Bun subprocess
 * against a temp `.mjs` file. The subprocess overhead is ~10-20 ms per
 * test, which is acceptable for the small number of cases here and keeps
 * the tests close to what users actually experience at runtime (real
 * ESM, real `node:*` imports, real `process.exit()`).
 */

// Mock transport client — the inline-script collector doesn't actually
// use it, but the CollectorStrategy interface requires one.
const mockClient: ScriptTransportClient = {
  exec: async () => ({
    exitCode: 0,
    stdout: "",
    stderr: "",
    timedOut: false,
  }),
};

function createConfig(
  overrides: Partial<InlineScriptConfig> = {},
): InlineScriptConfig {
  return {
    script: "export default { success: true };",
    timeout: 10_000,
    ...overrides,
  };
}

describe("InlineScriptCollector", () => {
  const collector = new InlineScriptCollector();

  describe("metadata", () => {
    it("has correct basic metadata", () => {
      expect(collector.id).toBe("inline-script");
      expect(collector.label).toBe("TypeScript script");
      expect(collector.description).toContain("TypeScript");
    });

    it("allows multiple instances", () => {
      expect(collector.allowMultiple).toBe(true);
    });
  });

  describe("modern ESM scripts", () => {
    it("executes a script with `export default {object}`", async () => {
      const config = createConfig({
        script: `export default { success: true, message: "All good", value: 42 };`,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.message).toBe("All good");
      expect(result.result.value).toBe(42);
      expect(result.error).toBeUndefined();
    });

    it("executes a script that imports from node:os", async () => {
      // This is the user-reported regression: `import { loadavg } from "os"`
      // failed at parse time with "Unexpected token '{'" because the
      // previous executor wrapped scripts in `new Function(...)`. Real
      // ESM execution makes it just work.
      const config = createConfig({
        script: `
          import { loadavg, cpus } from "node:os";
          const load = loadavg()[0];
          export default {
            success: load >= 0,
            message: \`cpus=\${cpus().length} load=\${load.toFixed(2)}\`,
            value: load,
          };
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(typeof result.result.value).toBe("number");
      expect(result.result.message).toMatch(/cpus=\d+ load=/);
    });

    it("supports top-level await", async () => {
      const config = createConfig({
        script: `
          await new Promise((r) => setTimeout(r, 10));
          export default { success: true, message: "awaited" };
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.message).toBe("awaited");
    });

    it("exposes `defineHealthCheck` as a runtime global (no import required)", async () => {
      // The editor advertises `defineHealthCheck` both as an ambient global
      // and as a named export from `@checkstack/sdk/healthcheck`. The global
      // form lets Monaco autocomplete `defineHea…` on a fresh module
      // without the user typing an import first. This test confirms the
      // runner actually installs the global onto `globalThis` so the
      // script runs.
      const config = createConfig({
        script: `export default defineHealthCheck({ success: true, value: 99, message: "via global" });`,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.value).toBe(99);
      expect(result.result.message).toBe("via global");
    });

    it("resolves the virtual `@checkstack/sdk/healthcheck` defineHealthCheck helper at runtime", async () => {
      // The editor advertises `import { defineHealthCheck } from
      // "@checkstack/sdk/healthcheck"` for IntelliSense + return-shape type
      // checking. At runtime, the collector rewrites that import to a
      // sibling helper file. This test verifies the rewrite actually
      // resolves — if it ever regressed (e.g. the regex stopped matching),
      // the script would throw "Cannot find module @checkstack/sdk/healthcheck"
      // and we'd catch it here.
      const config = createConfig({
        script: `
          import { defineHealthCheck } from "@checkstack/sdk/healthcheck";
          export default defineHealthCheck({ success: true, value: 7, message: "via helper" });
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.value).toBe(7);
      expect(result.result.message).toBe("via helper");
    });

    it("supports `export default async function (context)` callback form", async () => {
      const config = createConfig({
        script: `
          export default async function (ctx) {
            return { success: true, value: typeof ctx === "object" ? 1 : 0 };
          };
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.value).toBe(1);
    });
  });

  describe("legacy IIFE-style scripts (backwards compatibility)", () => {
    it("still supports `return { success: true }` at the top level", async () => {
      const config = createConfig({
        script: `return { success: true, message: "All good" };`,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.message).toBe("All good");
    });

    it("still supports `return true`", async () => {
      const config = createConfig({ script: "return true;" });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
    });

    it("treats a script with no return as successful", async () => {
      const config = createConfig({ script: "const x = 1 + 1;" });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
    });

    it("captures stdout as the run message when no message is returned", async () => {
      const config = createConfig({
        script: `console.log("hello from script"); return true;`,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.message).toContain("hello from script");
    });
  });

  describe("failure handling", () => {
    it("treats `return false` as failure", async () => {
      const config = createConfig({ script: "return false;" });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it("treats `return { success: false, message: ... }` as failure", async () => {
      const config = createConfig({
        script: `return { success: false, message: "Check failed" };`,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(false);
      expect(result.result.message).toBe("Check failed");
      expect(result.error).toBe("Check failed");
    });

    it("captures thrown errors", async () => {
      const config = createConfig({
        script: `throw new Error("Something went wrong");`,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(false);
      expect(result.error).toContain("Something went wrong");
    });

    it("captures syntax errors", async () => {
      const config = createConfig({ script: "const x = {" });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe("timeout", () => {
    it("kills long-running scripts when the timeout expires", async () => {
      const config = createConfig({
        script: `
          await new Promise((r) => setTimeout(r, 5000));
          export default { success: true };
        `,
        timeout: 1000,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(false);
      expect(result.result.timedOut).toBe(true);
      expect(result.error).toContain("timed out");
    }, 15_000);
  });

  describe("context.config", () => {
    it("exposes the collector configuration as `context.config`", async () => {
      const config = createConfig({
        script: `
          // @ts-ignore — context is injected by the runner
          export default { success: true, value: context.config.timeout };
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.value).toBe(10_000);
    });
  });

  describe("context.runContext", () => {
    it("exposes run-context metadata as `context.check` / `context.system`", async () => {
      const config = createConfig({
        script: `
          // @ts-ignore — context is injected by the runner
          export default { success: true, message: \`\${context.system.name}:\${context.check.id}\` };
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
        runContext: {
          check: { id: "check-7", name: "CPU load", intervalSeconds: 30 },
          system: { id: "system-3", name: "web-02" },
        },
      });

      expect(result.result.success).toBe(true);
      expect(result.result.message).toBe("web-02:check-7");
    });

    it("exposes the resolved environment as `context.environment.fields`", async () => {
      const config = createConfig({
        script: `
          // @ts-ignore — context is injected by the runner
          export default { success: true, message: \`\${context.environment.name}:\${context.environment.fields.baseUrl}\` };
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
        runContext: {
          check: { id: "check-7", name: "CPU load", intervalSeconds: 30 },
          system: { id: "system-3", name: "web-02" },
          environment: {
            id: "env-prod",
            name: "production",
            fields: { baseUrl: "https://prod.example.com" },
          },
        },
      });

      expect(result.result.success).toBe(true);
      expect(result.result.message).toBe("production:https://prod.example.com");
    });

    it("leaves `context.environment` undefined when the run has no environment", async () => {
      const config = createConfig({
        script: `
          // @ts-ignore — context is injected by the runner
          export default { success: true, message: typeof context.environment };
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
        runContext: {
          check: { id: "check-7", name: "CPU load", intervalSeconds: 30 },
          system: { id: "system-3", name: "web-02" },
        },
      });

      expect(result.result.success).toBe(true);
      expect(result.result.message).toBe("undefined");
    });

    it("still exposes `context.config` and does not crash when runContext is absent (back-compat)", async () => {
      const config = createConfig({
        script: `
          // @ts-ignore — context is injected by the runner
          export default { success: true, value: context.config.timeout, message: typeof context.system };
        `,
      });

      const result = await collector.execute({
        config,
        client: mockClient,
        pluginId: "script",
      });

      expect(result.result.success).toBe(true);
      expect(result.result.value).toBe(10_000);
      expect(result.result.message).toBe("undefined");
    });
  });

  describe("mergeResult", () => {
    it("aggregates execution time and success rate", () => {
      const run1 = {
        metadata: { success: true, executionTimeMs: 100, timedOut: false },
      };
      const run2 = {
        metadata: { success: true, executionTimeMs: 200, timedOut: false },
      };
      const run3 = {
        metadata: { success: false, executionTimeMs: 150, timedOut: false },
      };

      let aggregated = collector.mergeResult({
        existing: undefined,
        run: run1 as never,
      });
      aggregated = collector.mergeResult({
        existing: aggregated,
        run: run2 as never,
      });
      aggregated = collector.mergeResult({
        existing: aggregated,
        run: run3 as never,
      });

      expect(aggregated.avgExecutionTimeMs.avg).toBe(150);
      expect(aggregated.successRate.rate).toBeCloseTo(67, 0);
    });
  });
});

describe("InlineScriptCollector secret env injection + source-side masking", () => {
  it("injects the delivered secretEnv into the executor and masks it from output", async () => {
    const calls: Array<{ secretEnv?: Record<string, string> }> = [];
    const mockExecutor: InlineScriptExecutor = {
      execute: async (input) => {
        calls.push({ secretEnv: input.secretEnv });
        // Simulate a script that echoes its injected secret.
        return {
          result: { success: true, message: "token is gh_realSecret123" },
          stdout: "logged gh_realSecret123",
          stderr: "",
          timedOut: false,
        };
      },
    };
    const collector = new InlineScriptCollector(mockExecutor);

    const result = await collector.execute({
      config: createConfig({
        secretEnv: { API_TOKEN: "${{ secrets.tok }}" },
      }),
      client: mockClient,
      pluginId: "script",
      secretEnv: { API_TOKEN: "gh_realSecret123" },
    });

    // The executor received the injected env.
    expect(calls[0]?.secretEnv).toEqual({ API_TOKEN: "gh_realSecret123" });
    // The secret is redacted from the result message (source-side).
    expect(result.result.message).toBe("token is ****");
    expect(JSON.stringify(result)).not.toContain("gh_realSecret123");
  });

  it("does not mask anything when no secretEnv is delivered", async () => {
    const mockExecutor: InlineScriptExecutor = {
      execute: async () => ({
        result: { success: true, message: "nothing secret" },
        stdout: "plain output",
        stderr: "",
        timedOut: false,
      }),
    };
    const collector = new InlineScriptCollector(mockExecutor);
    const result = await collector.execute({
      config: createConfig(),
      client: mockClient,
      pluginId: "script",
    });
    expect(result.result.message).toBe("nothing secret");
  });
});

describe("InlineScriptCollector — global-only sandbox (no per-item override)", () => {
  const makeRecordingExecutor = (): {
    executor: InlineScriptExecutor;
    getInput: () => Record<string, unknown> | undefined;
  } => {
    let captured: Record<string, unknown> | undefined;
    return {
      getInput: () => captured,
      executor: {
        execute: async (input) => {
          captured = input as unknown as Record<string, unknown>;
          return {
            result: { success: true },
            stdout: "",
            stderr: "",
            timedOut: false,
          };
        },
      },
    };
  };

  it("never passes a `sandbox` field to the executor (policy is global-only)", async () => {
    const { executor, getInput } = makeRecordingExecutor();
    const collector = new InlineScriptCollector(executor);
    await collector.execute({
      config: createConfig(),
      client: mockClient,
      pluginId: "script",
    });
    expect(getInput()?.sandbox).toBeUndefined();
  });

  it("tolerates a stored stray `config.sandbox` (migration: stripped, no crash)", async () => {
    const { executor, getInput } = makeRecordingExecutor();
    const collector = new InlineScriptCollector(executor);
    const parsed = collector.config.schema.parse({
      script: "return true;",
      timeout: 5000,
      sandbox: { network: { mode: "unrestricted" } },
    });
    expect((parsed as Record<string, unknown>).sandbox).toBeUndefined();
    await collector.execute({
      config: parsed,
      client: mockClient,
      pluginId: "script",
    });
    expect(getInput()?.sandbox).toBeUndefined();
  });
});
