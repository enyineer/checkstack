import { type EsmScriptRunner, type ShellScriptRunner } from "@checkstack/backend-api/sandbox";
import { describe, expect, test } from "bun:test";

import {
  buildCollectorContext,
  buildShellRunContextEnv,
  runCollectorScriptTest,
} from "./collector-script-test";

function fakeEsm(impl: EsmScriptRunner["run"]): {
  runner: EsmScriptRunner;
  calls: Parameters<EsmScriptRunner["run"]>[0][];
} {
  const calls: Parameters<EsmScriptRunner["run"]>[0][] = [];
  return { calls, runner: { run: (o) => (calls.push(o), impl(o)) } };
}

function fakeShell(impl: ShellScriptRunner["run"]): {
  runner: ShellScriptRunner;
  calls: Parameters<ShellScriptRunner["run"]>[0][];
} {
  const calls: Parameters<ShellScriptRunner["run"]>[0][] = [];
  return { calls, runner: { run: (o) => (calls.push(o), impl(o)) } };
}

describe("buildShellRunContextEnv", () => {
  test("emits check + system vars when present", () => {
    const env = buildShellRunContextEnv({
      check: { id: "c1", name: "CPU", intervalSeconds: 60 },
      system: { id: "s1", name: "web-1" },
    });
    expect(env).toEqual({
      CHECKSTACK_CHECK_ID: "c1",
      CHECKSTACK_CHECK_NAME: "CPU",
      CHECKSTACK_CHECK_INTERVAL_SECONDS: "60",
      CHECKSTACK_SYSTEM_ID: "s1",
      CHECKSTACK_SYSTEM_NAME: "web-1",
    });
  });

  test("emits nothing for an empty run context", () => {
    expect(buildShellRunContextEnv(undefined)).toEqual({});
  });

  test("emits only the provided half", () => {
    const env = buildShellRunContextEnv({
      system: { id: "s1", name: "web-1" },
    });
    expect(env).toEqual({
      CHECKSTACK_SYSTEM_ID: "s1",
      CHECKSTACK_SYSTEM_NAME: "web-1",
    });
  });

  test("emits CHECKSTACK_ENV_* vars mirroring the real shell collector", () => {
    const env = buildShellRunContextEnv({
      system: { id: "s1", name: "web-1" },
      environment: {
        id: "env-prod",
        name: "production",
        fields: { baseUrl: "https://prod.example.com", region: "eu-west-1" },
      },
    });
    expect(env).toEqual({
      CHECKSTACK_SYSTEM_ID: "s1",
      CHECKSTACK_SYSTEM_NAME: "web-1",
      CHECKSTACK_ENV_ID: "env-prod",
      CHECKSTACK_ENV_NAME: "production",
      CHECKSTACK_ENV_BASE_URL: "https://prod.example.com",
      CHECKSTACK_ENV_REGION: "eu-west-1",
    });
  });

  test("keeps the first key on a normalized collision (first-wins)", () => {
    const env = buildShellRunContextEnv({
      environment: {
        id: "e",
        name: "n",
        fields: { baseUrl: "first", "base-url": "second" },
      },
    });
    expect(env.CHECKSTACK_ENV_BASE_URL).toBe("first");
  });

  test("emits CHECKSTACK_SYSTEM_<FIELD> vars for the system's custom fields", () => {
    const env = buildShellRunContextEnv({
      system: {
        id: "s1",
        name: "web-1",
        metadata: { baseUrl: "https://sys.example.com", tier: "1" },
      },
    });
    expect(env).toEqual({
      CHECKSTACK_SYSTEM_ID: "s1",
      CHECKSTACK_SYSTEM_NAME: "web-1",
      CHECKSTACK_SYSTEM_BASE_URL: "https://sys.example.com",
      CHECKSTACK_SYSTEM_TIER: "1",
    });
  });

  test("a system field named id/name cannot clobber the structural var", () => {
    const env = buildShellRunContextEnv({
      system: { id: "s1", name: "web-1", metadata: { name: "nope" } },
    });
    expect(env.CHECKSTACK_SYSTEM_NAME).toBe("web-1");
  });
});

describe("buildCollectorContext", () => {
  test("always includes config, includes check/system only when present", () => {
    expect(buildCollectorContext({ config: { threshold: 1 } })).toEqual({
      config: { threshold: 1 },
    });
    expect(
      buildCollectorContext({
        config: {},
        runContext: { check: { id: "c", name: "n", intervalSeconds: 30 } },
      }),
    ).toEqual({
      config: {},
      check: { id: "c", name: "n", intervalSeconds: 30 },
    });
  });

  test("defaults config to an empty object", () => {
    expect(buildCollectorContext({})).toEqual({ config: {} });
  });

  test("includes environment when present, mirroring the inline collector", () => {
    expect(
      buildCollectorContext({
        config: {},
        runContext: {
          environment: {
            id: "env-prod",
            name: "production",
            fields: { baseUrl: "https://prod.example.com" },
          },
        },
      }),
    ).toEqual({
      config: {},
      environment: {
        id: "env-prod",
        name: "production",
        fields: { baseUrl: "https://prod.example.com" },
      },
    });
  });

  test("passes the system's metadata through to context.system", () => {
    const ctx = buildCollectorContext({
      config: {},
      runContext: {
        system: { id: "s1", name: "web-1", metadata: { baseUrl: "https://s" } },
      },
    });
    expect(ctx.system).toEqual({
      id: "s1",
      name: "web-1",
      metadata: { baseUrl: "https://s" },
    });
  });
});

describe("runCollectorScriptTest — typescript", () => {
  test("runs with the healthcheck helper + built context", async () => {
    const { runner, calls } = fakeEsm(async () => ({
      result: { success: true, value: 0.4 },
      stdout: "",
      stderr: "",
      timedOut: false,
    }));
    const out = await runCollectorScriptTest({
      input: {
        kind: "typescript",
        script: "export default { success: true }",
        config: { threshold: 0.6 },
        runContext: { check: { id: "c", name: "Load", intervalSeconds: 60 } },
        timeoutMs: 5000,
      },
      deps: { esmRunner: runner },
    });
    expect(calls[0]?.helperModuleName).toBe("@checkstack/sdk/healthcheck");
    expect(calls[0]?.helperFunctionName).toBe("defineHealthCheck");
    expect(calls[0]?.context).toEqual({
      config: { threshold: 0.6 },
      check: { id: "c", name: "Load", intervalSeconds: 60 },
    });
    expect(out.result).toEqual({ success: true, value: 0.4 });
    expect(out.error).toBeUndefined();
  });

  test("surfaces a thrown error and a timeout", async () => {
    const thrown = await runCollectorScriptTest({
      input: { kind: "typescript", script: "throw 1", timeoutMs: 1000 },
      deps: { esmRunner: fakeEsm(async () => ({ error: "boom", stdout: "", stderr: "", timedOut: false })).runner },
    });
    expect(thrown.error).toBe("boom");

    const timedOut = await runCollectorScriptTest({
      input: { kind: "typescript", script: "while(1){}", timeoutMs: 50 },
      deps: { esmRunner: fakeEsm(async () => ({ stdout: "", stderr: "", timedOut: true })).runner },
    });
    expect(timedOut.timedOut).toBe(true);
    expect(timedOut.error).toBe("Script execution timed out");
  });

  test("catches an unexpected runner rejection", async () => {
    const out = await runCollectorScriptTest({
      input: { kind: "typescript", script: "x", timeoutMs: 1000 },
      deps: {
        esmRunner: fakeEsm(async () => {
          throw new Error("spawn failed");
        }).runner,
      },
    });
    expect(out.error).toBe("spawn failed");
  });
});

describe("runCollectorScriptTest — shell", () => {
  test("injects CHECKSTACK_* run-context env + merges explicit env", async () => {
    const { runner, calls } = fakeShell(async () => ({
      exitCode: 0,
      stdout: "ok",
      stderr: "",
      timedOut: false,
    }));
    const out = await runCollectorScriptTest({
      input: {
        kind: "shell",
        script: "echo $CHECKSTACK_CHECK_NAME",
        runContext: { check: { id: "c", name: "Disk", intervalSeconds: 30 } },
        env: { EXTRA: "1" },
        timeoutMs: 3000,
      },
      deps: { shellRunner: runner },
    });
    const env = calls[0]?.env ?? {};
    expect(env.CHECKSTACK_CHECK_NAME).toBe("Disk");
    expect(env.EXTRA).toBe("1");
    expect(out.exitCode).toBe(0);
    expect(out.stdout).toBe("ok");
  });

  // Regression: a non-zero exit is a completed run whose exit code the rules
  // grade, matching the real shell collector. It used to come back as
  // `error: "Shell script exited with code 5"`, so the editor's test panel
  // showed a failed run where a real run records `exitCode: 5`.
  test("reports a non-zero exit as the exit code, not an error", async () => {
    const out = await runCollectorScriptTest({
      input: { kind: "shell", script: "exit 5", timeoutMs: 1000 },
      deps: {
        shellRunner: fakeShell(async () => ({
          exitCode: 5,
          stdout: "",
          stderr: "bad",
          timedOut: false,
        })).runner,
      },
    });
    expect(out.exitCode).toBe(5);
    expect(out.error).toBeUndefined();
    expect(out.stderr).toBe("bad");
    expect(out.timedOut).toBe(false);
  });

  test("reports a runner failure (script could not start) as an error", async () => {
    const out = await runCollectorScriptTest({
      input: { kind: "shell", script: "true", timeoutMs: 1000 },
      deps: {
        shellRunner: fakeShell(async () => {
          throw new Error("spawn sh ENOENT");
        }).runner,
      },
    });
    expect(out.error).toBe("spawn sh ENOENT");
  });

  test("reports a script the sandbox refused as an error", async () => {
    const out = await runCollectorScriptTest({
      input: { kind: "shell", script: "true", timeoutMs: 1000 },
      deps: {
        shellRunner: fakeShell(async () => ({
          exitCode: -1,
          stdout: "",
          stderr: "sandbox unavailable: network",
          timedOut: false,
          error: "sandbox unavailable: network",
        })).runner,
      },
    });
    expect(out.error).toBe("sandbox unavailable: network");
  });

  test("reports a timeout as an error", async () => {
    const out = await runCollectorScriptTest({
      input: { kind: "shell", script: "sleep 9", timeoutMs: 10 },
      deps: {
        shellRunner: fakeShell(async () => ({
          exitCode: -1,
          stdout: "",
          stderr: "",
          timedOut: true,
        })).runner,
      },
    });
    expect(out.timedOut).toBe(true);
    expect(out.error).toContain("timed out");
  });
});

describe("runCollectorScriptTest secret placeholders + overrides (decision 4)", () => {
  test("injects __SECRET_<NAME>__ placeholders into the collector env by default", async () => {
    const { runner, calls } = fakeEsm(async (opts) => ({
      result: opts.env ?? null,
      stdout: "",
      stderr: "",
      timedOut: false,
    }));
    await runCollectorScriptTest({
      input: {
        kind: "typescript",
        script: "export default () => ({ success: true })",
        timeoutMs: 1000,
        secretEnv: { TOKEN: "${{ secrets.api }}" },
      },
      deps: { esmRunner: runner },
    });
    expect(calls[0]?.env).toEqual({ TOKEN: "__SECRET_api__" });
  });

  test("injects + masks a user override (no real resolution)", async () => {
    const { runner, calls } = fakeShell(async () => ({
      exitCode: 0,
      stdout: "value=override-secret",
      stderr: "",
      timedOut: false,
    }));
    const out = await runCollectorScriptTest({
      input: {
        kind: "shell",
        script: "echo value=$TOKEN",
        timeoutMs: 1000,
        secretEnv: { TOKEN: "${{ secrets.api }}" },
        secretOverrides: { api: "override-secret" },
      },
      deps: { shellRunner: runner },
    });
    expect(calls[0]?.env?.TOKEN).toBe("override-secret");
    expect(out.stdout).toBe("value=****");
    expect(JSON.stringify(out)).not.toContain("override-secret");
  });

  test("no secretEnv -> no secret env injected (least-privilege)", async () => {
    const { runner, calls } = fakeEsm(async (opts) => ({
      result: opts.env ?? null,
      stdout: "",
      stderr: "",
      timedOut: false,
    }));
    await runCollectorScriptTest({
      input: {
        kind: "typescript",
        script: "export default () => ({ success: true })",
        timeoutMs: 1000,
      },
      deps: { esmRunner: runner },
    });
    expect(calls[0]?.env).toBeUndefined();
  });
});
