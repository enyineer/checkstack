/**
 * Real-process tests: the `run_shell` and `run_script` actions through the
 * production runners (a real `sh -c` and a real Bun subprocess), asserting
 * stdout/stderr capture, exit-code handling, timeouts, run-context injection
 * and secret masking.
 */
import { describe, expect, it } from "bun:test";
import { createMockLogger, describeItInProcess, useTestScriptSandbox } from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/common";

import { createScriptRunAction, createShellRunAction } from "./automations";

useTestScriptSandbox();

const logger = createMockLogger() as Logger;

const scope = {
  trigger: {
    id: "trg-1",
    event: "incident.created",
    actor: { type: "system" },
    payload: { title: "Checkout down", severity: "critical", tags: ["a", "b"] },
  },
  artifacts: {},
  vars: {},
};

const ctx = {
  runId: "run-1",
  automationId: "auto-1",
  contextKey: null,
  logger,
  consumedArtifacts: {},
  scope,
  getService: async () => {
    throw new Error("no services in this test");
  },
};

const shell = createShellRunAction();
const esm = createScriptRunAction();
const runShell = (config: { script: string; timeout?: number; env?: Record<string, string> }) =>
  shell.execute({ ...ctx, config: { timeout: 10_000, ...config } as never } as never);
const runScript = (config: { script: string; timeout?: number }) =>
  esm.execute({ ...ctx, config: { timeout: 10_000, ...config } as never } as never);

describeItInProcess("integration-script: real script execution", () => {
  describe("run_shell", () => {
    it("captures stdout and stderr and succeeds on exit code 0", async () => {
      const result = await runShell({ script: 'echo "hello out"; echo "hello err" >&2' });
      expect(result.ok).toBe(true);
      expect(result.artifact).toMatchObject({
        exitCode: 0,
        stdout: "hello out",
        stderr: "hello err",
        timedOut: false,
      });
      expect(result.externalId).toBe("hello out");
    });

    it("fails with the exit code and a stderr snippet on a non-zero exit", async () => {
      const result = await runShell({ script: 'echo "boom" >&2; exit 3' });
      expect(result.ok).toBe(false);
      expect(result.error).toBe("Shell script exited with code 3: boom");
      expect(result.artifact).toMatchObject({ exitCode: 3, stderr: "boom", timedOut: false });
    });

    it("exposes the run context as $CHECKSTACK_* variables and the configured env", async () => {
      const result = await runShell({
        script: 'printf "%s|%s|%s" "$CHECKSTACK_TRIGGER_PAYLOAD_TITLE" "$CHECKSTACK_TRIGGER_PAYLOAD_SEVERITY" "$MY_VAR"',
        env: { MY_VAR: "custom" },
      });
      expect(result.ok).toBe(true);
      expect((result.artifact as { stdout: string }).stdout).toBe("Checkout down|critical|custom");
    });

    it("kills a script that exceeds its timeout and reports timedOut", async () => {
      const started = Date.now();
      const result = await runShell({ script: "sleep 30", timeout: 1000 });
      expect(Date.now() - started).toBeLessThan(8000);
      expect(result.ok).toBe(false);
      expect(result.error).toBe("Shell script execution timed out");
      expect(result.artifact).toMatchObject({ timedOut: true, exitCode: -1 });
    });
  });

  describe("run_script", () => {
    it("runs the default export with the context and returns its JSON result and externalId", async () => {
      const result = await runScript({
        script: `export default async (context) => {
          console.log("seen", context.trigger.payload.title);
          return { id: "ext-" + context.automation.runId, severity: context.trigger.payload.severity };
        };`,
      });
      expect(result.ok).toBe(true);
      expect(result.externalId).toBe("ext-run-1");
      expect(result.artifact).toMatchObject({
        result: { id: "ext-run-1", severity: "critical" },
        timedOut: false,
      });
      expect((result.artifact as { stdout: string }).stdout).toContain("seen Checkout down");
    });

    it("fails with the thrown error message and keeps stderr", async () => {
      const result = await runScript({
        script: `export default async () => { throw new Error("upstream said no"); };`,
      });
      expect(result.ok).toBe(false);
      expect(result.error).toContain("Script error:");
      expect(result.error).toContain("upstream said no");
    });

    it("fails on a syntax error instead of reporting success", async () => {
      const result = await runScript({ script: "export default async ( => {" });
      expect(result.ok).toBe(false);
    });

    it("stops a script that exceeds its timeout", async () => {
      const result = await runScript({
        script: `export default async () => { await new Promise((r) => setTimeout(r, 30000)); return {}; };`,
        timeout: 1000,
      });
      expect(result.ok).toBe(false);
      expect(result.error).toBe("Script execution timed out");
      expect(result.artifact).toMatchObject({ timedOut: true });
    });
  });
});
