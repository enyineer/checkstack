import { describe, expect, it } from "bun:test";
import { describeItInProcess, runProbe, useTestScriptSandbox } from "@checkstack/test-utils-backend";
import { ExecuteCollector } from "./execute-collector";
import { InlineScriptCollector } from "./inline-script-collector";
import { ScriptHealthCheckStrategy } from "./strategy";

useTestScriptSandbox();

// The REAL strategy with its default executors: a real `sh -c` subprocess for
// the shell collector and a real JS subprocess for the inline collector.

const strategy = new ScriptHealthCheckStrategy();
const shell = new ExecuteCollector();
const inline = new InlineScriptCollector();

function probeShell({
  script,
  timeout = 10_000,
  env,
  rules,
}: {
  script: string;
  timeout?: number;
  env?: Record<string, string>;
  rules?: unknown;
}) {
  return runProbe({
    strategy,
    strategyConfig: {},
    collector: shell,
    collectorConfig: { script, timeout, ...(env ? { env } : {}) },
    rules,
  });
}

function probeInline({
  script,
  timeout = 15_000,
  rules,
}: {
  script: string;
  timeout?: number;
  rules?: unknown;
}) {
  return runProbe({
    strategy,
    strategyConfig: {},
    collector: inline,
    collectorConfig: { script, timeout },
    rules,
  });
}

describeItInProcess("Script strategy + shell collector (real sh -c)", () => {
  it("exit 0: stdout, exitCode and success are exposed", async () => {
    const outcome = await probeShell({
      script: "echo hello; echo oops 1>&2",
      rules: [
        { field: "exitCode", operator: "equals", value: 0 },
        { field: "stdout", operator: "contains", value: "hello" },
      ],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.exitCode).toBe(0);
    expect(outcome.result?.success).toBe(true);
    expect(outcome.result?.stdout.trim()).toBe("hello");
    expect(outcome.result?.stderr.trim()).toBe("oops");
    expect(outcome.result?.timedOut).toBe(false);
    expect(outcome.verdict).toBe("healthy");
  });

  it("a non-zero exit is a successful collection exposing exitCode and success=false", async () => {
    const outcome = await probeShell({
      script: "exit 3",
      rules: [{ field: "exitCode", operator: "equals", value: 3 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.exitCode).toBe(3);
    expect(outcome.result?.success).toBe(false);
    expect(outcome.verdict).toBe("healthy");
  });

  it("a non-zero exit fails the default 'exitCode equals 0' assertion, not the collector", async () => {
    const outcome = await probeShell({
      script: "exit 1",
      rules: [{ field: "exitCode", operator: "equals", value: 0 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.verdict).not.toBe("healthy");
  });

  it("passes configured env vars to the script", async () => {
    const outcome = await probeShell({
      script: 'printf "%s" "$IT_GREETING"',
      env: { IT_GREETING: "howdy" },
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.stdout).toBe("howdy");
  });

  it("a script that exceeds its timeout is a transport failure with timedOut=true", async () => {
    const outcome = await probeShell({ script: "sleep 30", timeout: 500 });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.result?.timedOut).toBe(true);
    expect(outcome.result?.success).toBe(false);
    expect(outcome.verdict).toBe("unhealthy");
  }, 15_000);
});

describeItInProcess("Script strategy + inline script collector (real subprocess)", () => {
  it("a script returning { success: true, value } exposes message and value", async () => {
    const outcome = await probeInline({
      script: 'export default { success: true, message: "all good", value: 42 };',
      rules: [{ field: "value", operator: "equals", value: 42 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.success).toBe(true);
    expect(outcome.result?.message).toBe("all good");
    expect(outcome.result?.value).toBe(42);
    expect(outcome.verdict).toBe("healthy");
  }, 20_000);

  it("a script explicitly returning { success: false } maps to the collector error (documented exception)", async () => {
    const outcome = await probeInline({
      script: 'export default { success: false, message: "disk almost full" };',
    });
    expect(outcome.transportFailure).toBe("disk almost full");
    expect(outcome.result?.success).toBe(false);
    expect(outcome.verdict).toBe("unhealthy");
  }, 20_000);

  it("a script that throws is a transport failure", async () => {
    const outcome = await probeInline({ script: 'throw new Error("kaboom");' });
    expect(outcome.transportFailure).toMatch(/kaboom/);
    expect(outcome.verdict).toBe("unhealthy");
  }, 20_000);

  it("a script that exceeds its timeout is a transport failure with timedOut=true", async () => {
    const outcome = await probeInline({
      script: "await new Promise((resolve) => setTimeout(resolve, 30000));\nexport default true;",
      timeout: 1000,
    });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.result?.timedOut).toBe(true);
    expect(outcome.verdict).toBe("unhealthy");
  }, 20_000);
});
