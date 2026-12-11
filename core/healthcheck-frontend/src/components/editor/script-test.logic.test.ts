import { describe, expect, test } from "bun:test";
import {
  SCRIPT_RESULT_SECTION_ID,
  SCRIPT_TEST_MAX_TIMEOUT_MS,
  buildScriptTestInput,
  collectorScriptEnvelope,
  invalidInputRun,
  normaliseScriptReturn,
  scriptResultFields,
  scriptRunOutcome,
  scriptRunSummary,
  seedSampleContext,
  type CollectorScriptRun,
} from "./script-test.logic";

const run = (overrides: Partial<CollectorScriptRun> = {}): CollectorScriptRun => ({
  stdout: "",
  stderr: "",
  durationMs: 42,
  timedOut: false,
  ...overrides,
});

describe("scriptRunOutcome", () => {
  test("completed, timed out, crashed", () => {
    expect(scriptRunOutcome(run({ exitCode: 3 }))).toBe("completed");
    expect(scriptRunOutcome(run({ timedOut: true, error: "timed out" }))).toBe("timedOut");
    expect(scriptRunOutcome(run({ error: "spawn ENOENT" }))).toBe("crashed");
  });
});

describe("normaliseScriptReturn (mirrors the inline-script collector)", () => {
  test("nothing returned is success", () => {
    expect(normaliseScriptReturn(undefined)).toEqual({ success: true });
    expect(normaliseScriptReturn(null)).toEqual({ success: true });
  });
  test("a boolean is the verdict, a number a successful value", () => {
    expect(normaliseScriptReturn(false)).toEqual({ success: false });
    expect(normaliseScriptReturn(7)).toEqual({ success: true, value: 7 });
  });
  test("an object carries success / message / value; wrong types are dropped", () => {
    expect(normaliseScriptReturn({ success: false, message: "disk full", value: 97 })).toEqual({
      success: false,
      message: "disk full",
      value: 97,
    });
    expect(normaliseScriptReturn({ success: "no", value: "97" })).toEqual({ success: true });
  });
  test("anything else becomes the message", () => {
    expect(normaliseScriptReturn("ok")).toEqual({ success: true, message: "ok" });
  });
});

describe("scriptResultFields", () => {
  test("shell: exit 3 is a completed run with exitCode 3 and success false", () => {
    expect(scriptResultFields({ kind: "shell", run: run({ exitCode: 3 }) })).toEqual({
      exitCode: 3,
      success: false,
      executionTimeMs: 42,
      timedOut: false,
    });
  });
  test("shell: a timeout is never success", () => {
    expect(
      scriptResultFields({ kind: "shell", run: run({ exitCode: 0, timedOut: true, error: "t" }) }),
    ).toMatchObject({ success: false, timedOut: true });
  });
  test("typescript: returned fields, stdout as the fallback message", () => {
    expect(
      scriptResultFields({ kind: "typescript", run: run({ result: { value: 0.4 }, stdout: "load ok" }) }),
    ).toEqual({ success: true, message: "load ok", value: 0.4, executionTimeMs: 42, timedOut: false });
  });
  test("typescript: a crash records success false with the error as message", () => {
    expect(scriptResultFields({ kind: "typescript", run: run({ error: "ReferenceError: x" }) })).toEqual({
      success: false,
      message: "ReferenceError: x",
      executionTimeMs: 42,
      timedOut: false,
    });
  });
});

describe("scriptRunSummary", () => {
  test("shell", () => {
    expect(scriptRunSummary({ kind: "shell", run: run({ exitCode: 0 }) })).toBe("Exited with code 0");
    expect(scriptRunSummary({ kind: "shell", run: run({ exitCode: 3 }) })).toBe(
      "Exited with code 3, a result your rules grade",
    );
  });
  test("typescript", () => {
    expect(
      scriptRunSummary({ kind: "typescript", run: run({ result: { success: true, message: "fine" } }) }),
    ).toBe("Returned success: true: fine");
    expect(scriptRunSummary({ kind: "typescript", run: run({ result: false }) })).toBe(
      "Returned success: false, so the run fails",
    );
  });
  test("timeout and crash", () => {
    expect(scriptRunSummary({ kind: "shell", run: run({ timedOut: true, durationMs: 5000 }) })).toBe(
      "Timed out after 5000 ms, so the run fails before any rule is checked",
    );
    expect(scriptRunSummary({ kind: "typescript", run: run({ error: "boom" }) })).toBe(
      "The script could not complete: boom",
    );
  });
  test("a long message is truncated", () => {
    const summary = scriptRunSummary({
      kind: "typescript",
      run: run({ result: { success: true, message: "x".repeat(500) } }),
    });
    expect(summary.length).toBeLessThan(200);
    expect(summary.endsWith("…")).toBe(true);
  });
});

describe("collectorScriptEnvelope", () => {
  test("shell non-zero exit passes the run (the rules decide) with pickable fields and streams", () => {
    const envelope = collectorScriptEnvelope({
      kind: "shell",
      run: run({ exitCode: 3, stdout: "out", stderr: "err" }),
    });
    expect(envelope.verdict).toBe("passed");
    expect(envelope.sections.map((section) => section.id)).toEqual([
      SCRIPT_RESULT_SECTION_ID,
      "stdout",
      "stderr",
    ]);
    const result = envelope.sections[0];
    expect(result?.kind === "value" ? result.value : undefined).toMatchObject({ exitCode: 3 });
    expect(envelope.assertable?.map((field) => field.field)).toEqual([
      "exitCode",
      "success",
      "executionTimeMs",
      "timedOut",
    ]);
    expect(envelope.assertable?.every((field) => field.sectionId === SCRIPT_RESULT_SECTION_ID)).toBe(true);
  });
  test("a timeout or crash is a transport failure", () => {
    expect(collectorScriptEnvelope({ kind: "shell", run: run({ timedOut: true }) }).verdict).toBe(
      "transportFailure",
    );
    expect(collectorScriptEnvelope({ kind: "typescript", run: run({ error: "boom" }) }).verdict).toBe(
      "transportFailure",
    );
  });
  test("typescript success:false fails, and the raw returned value is its own section", () => {
    const envelope = collectorScriptEnvelope({
      kind: "typescript",
      run: run({ result: { success: false, message: "down", extra: 1 } }),
    });
    expect(envelope.verdict).toBe("failed");
    expect(envelope.sections.map((section) => section.id)).toEqual([SCRIPT_RESULT_SECTION_ID, "return"]);
    expect(envelope.durationMs).toBe(42);
  });
});

describe("seedSampleContext", () => {
  test("carries the config minus the script, plus the placeholder run context", () => {
    const seeded = JSON.parse(seedSampleContext({ config: { script: "exit 0", timeout: 5000 } }));
    expect(seeded.config).toEqual({ timeout: 5000 });
    expect(seeded.check.id).toBe("test-check");
    expect(seeded.system.metadata).toEqual({});
    expect(seeded.environment.fields).toEqual({});
  });
});

describe("buildScriptTestInput", () => {
  const sample = seedSampleContext({ config: {} });

  test("shell: forwards env (strings only), cwd, secrets and the capped timeout", () => {
    const built = buildScriptTestInput({
      kind: "shell",
      script: "echo $A",
      config: { env: { A: "1", B: 2 }, cwd: "/srv", timeout: 120_000 },
      sampleContext: sample,
      secretEnv: { TOKEN: "${{ secrets.token }}" },
      secretOverrides: { token: "test" },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.input.env).toEqual({ A: "1" });
    expect(built.input.workingDirectory).toBe("/srv");
    expect(built.input.timeoutMs).toBe(SCRIPT_TEST_MAX_TIMEOUT_MS);
    expect(built.input.secretEnv).toEqual({ TOKEN: "${{ secrets.token }}" });
    expect(built.input.secretOverrides).toEqual({ token: "test" });
    expect(built.input.runContext?.environment?.name).toBe("Production");
  });

  test("shell: a templated cwd is not sent (only a real run renders it)", () => {
    const built = buildScriptTestInput({
      kind: "shell",
      script: "pwd",
      config: { cwd: "{{ environment.workdir }}" },
      sampleContext: sample,
    });
    expect(built.ok && built.input.workingDirectory).toBeFalsy();
  });

  test("typescript: no env / cwd, the collector timeout is used when lower", () => {
    const built = buildScriptTestInput({
      kind: "typescript",
      script: "export default true",
      config: { env: { A: "1" }, cwd: "/srv", timeout: 2000 },
      sampleContext: sample,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.input.env).toBeUndefined();
    expect(built.input.workingDirectory).toBeUndefined();
    expect(built.input.timeoutMs).toBe(2000);
  });

  test("an empty sample is fine", () => {
    const built = buildScriptTestInput({ kind: "shell", script: "true", config: {}, sampleContext: "  " });
    expect(built.ok).toBe(true);
  });

  test("malformed JSON and a wrongly shaped sample are reported, not thrown", () => {
    const badJson = buildScriptTestInput({ kind: "shell", script: "true", config: {}, sampleContext: "{ nope" });
    expect(badJson).toMatchObject({ ok: false });
    expect(!badJson.ok && badJson.error).toContain("not valid JSON");

    const badShape = buildScriptTestInput({
      kind: "shell",
      script: "true",
      config: {},
      sampleContext: JSON.stringify({ check: { id: "c", name: "n", intervalSeconds: "60" } }),
    });
    expect(!badShape.ok && badShape.error).toContain("check.intervalSeconds");
  });

  test("invalidInputRun renders as a run that could not complete", () => {
    expect(collectorScriptEnvelope({ kind: "shell", run: invalidInputRun("bad") }).verdict).toBe(
      "transportFailure",
    );
  });
});
