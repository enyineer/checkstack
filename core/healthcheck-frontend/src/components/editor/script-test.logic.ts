/**
 * Pure logic for the health-check script collectors' inline "Test script"
 * panel (the TypeScript `inline-script` collector and the shell `execute`
 * collector). The generic `ScriptTestPanel` in `@checkstack/ui` renders the
 * result; this module owns the health-check SEMANTICS of a script run:
 *
 * - The fields a real run records (`exitCode`, `success`, `message`,
 *   `value`, `executionTimeMs`, `timedOut`) are shown in one "Result" section
 *   whose values can be picked into rules, exactly like a check run.
 * - A shell script that exits non-zero COMPLETED: its exit code is a result
 *   the rules grade (the collector default is `exitCode equals 0`). Only a
 *   script that could not start or timed out fails the run before rules.
 * - A TypeScript script's returned `success: false` (or a throw) is the
 *   script's own verdict and fails the run with its message; `value` and
 *   `message` are results the rules grade.
 *
 * Mirrors `healthcheck-script-backend`'s collectors (kept local: a frontend
 * never imports a backend plugin). Change both together.
 */
import { z } from "zod";
import {
  extractErrorMessage,
  type AssertableFieldDto,
  type ResultEnvelope,
  type ResultSection,
} from "@checkstack/common";
import {
  CollectorTestRunContextSchema,
  type CollectorScriptTestInputDto,
  type CollectorTestRunContextDto,
} from "@checkstack/healthcheck-common";

export type CollectorScriptKind = "typescript" | "shell";

/** One script test run as the RPC returns it. */
export interface CollectorScriptRun {
  result?: unknown;
  stdout: string;
  stderr: string;
  exitCode?: number;
  durationMs: number;
  timedOut: boolean;
  error?: string;
}

/** Section id of the "Result" fields (the pick target for rules). */
export const SCRIPT_RESULT_SECTION_ID = "result";

/** Longest test run the editor asks for (the real collector may allow more). */
export const SCRIPT_TEST_MAX_TIMEOUT_MS = 30_000;

/** One line under the Run button: what fails a run vs. what rules grade. */
export const SCRIPT_OUTCOME_NOTES: Record<CollectorScriptKind, string> = {
  shell:
    "A non-zero exit code is a result your rules grade (by default the exit code must be 0). A script that cannot start or times out fails the run before any rule is checked.",
  typescript:
    "Returned fields are results your rules grade. Returning success: false or throwing fails the run with your message, and a timeout fails it before any rule is checked.",
};

/** How the run ended, before any rule is applied. */
export type ScriptRunOutcome = "completed" | "timedOut" | "crashed";

export function scriptRunOutcome(run: CollectorScriptRun): ScriptRunOutcome {
  if (run.timedOut) return "timedOut";
  if (run.error !== undefined) return "crashed";
  return "completed";
}

/** What an inline script's return value means (mirrors the collector). */
export interface NormalisedScriptReturn {
  success: boolean;
  message?: string;
  value?: number;
}

/**
 * Normalise a TypeScript script's returned value the way the
 * `inline-script` collector does: nothing is success, a boolean is the
 * verdict, a number is a successful `value`, an object carries
 * `success` / `message` / `value`, anything else becomes the message.
 */
export function normaliseScriptReturn(raw: unknown): NormalisedScriptReturn {
  if (raw === undefined || raw === null) return { success: true };
  if (typeof raw === "boolean") return { success: raw };
  if (typeof raw === "number") return { success: true, value: raw };
  if (typeof raw === "object") {
    const success = Reflect.get(raw, "success");
    const message = Reflect.get(raw, "message");
    const value = Reflect.get(raw, "value");
    return {
      success: typeof success === "boolean" ? success : true,
      ...(typeof message === "string" ? { message } : {}),
      ...(typeof value === "number" ? { value } : {}),
    };
  }
  return { success: true, message: String(raw) };
}

/** Labels and kinds of the fields each collector records (its result contract). */
const RESULT_FIELDS: Record<CollectorScriptKind, AssertableFieldDto[]> = {
  shell: [
    { field: "exitCode", label: "Exit code", kind: "number" },
    { field: "success", label: "Success", kind: "boolean" },
    { field: "executionTimeMs", label: "Execution time", kind: "duration", unit: "ms" },
    { field: "timedOut", label: "Timed out", kind: "boolean" },
  ],
  typescript: [
    { field: "success", label: "Success", kind: "boolean" },
    { field: "message", label: "Message", kind: "string" },
    { field: "value", label: "Value", kind: "number" },
    { field: "executionTimeMs", label: "Execution time", kind: "duration", unit: "ms" },
    { field: "timedOut", label: "Timed out", kind: "boolean" },
  ],
};

/**
 * The result fields a real run of this collector would record for `run`,
 * in the collector's own field names (so a picked value maps 1:1 to a rule
 * field). `stdout` / `stderr` are streams, shown separately.
 */
export function scriptResultFields({
  kind,
  run,
}: {
  kind: CollectorScriptKind;
  run: CollectorScriptRun;
}): Record<string, unknown> {
  const outcome = scriptRunOutcome(run);
  if (kind === "shell") {
    return {
      ...(run.exitCode === undefined ? {} : { exitCode: run.exitCode }),
      success: outcome === "completed" && run.exitCode === 0,
      executionTimeMs: run.durationMs,
      timedOut: run.timedOut,
    };
  }
  if (outcome !== "completed") {
    return {
      success: false,
      ...(run.error === undefined ? {} : { message: run.error }),
      executionTimeMs: run.durationMs,
      timedOut: run.timedOut,
    };
  }
  const normalised = normaliseScriptReturn(run.result);
  // The collector falls back to stdout as the message.
  const message =
    normalised.message ?? (run.stdout.length > 0 ? run.stdout : undefined);
  return {
    success: normalised.success,
    ...(message === undefined ? {} : { message }),
    ...(normalised.value === undefined ? {} : { value: normalised.value }),
    executionTimeMs: run.durationMs,
    timedOut: false,
  };
}

function truncate(text: string, max = 160): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The one-line summary of a run. */
export function scriptRunSummary({
  kind,
  run,
}: {
  kind: CollectorScriptKind;
  run: CollectorScriptRun;
}): string {
  const outcome = scriptRunOutcome(run);
  if (outcome === "timedOut") {
    return `Timed out after ${run.durationMs} ms, so the run fails before any rule is checked`;
  }
  if (outcome === "crashed") {
    return `The script could not complete: ${truncate(run.error ?? "unknown error")}`;
  }
  if (kind === "shell") {
    return run.exitCode === 0
      ? "Exited with code 0"
      : `Exited with code ${run.exitCode ?? "unknown"}, a result your rules grade`;
  }
  const normalised = normaliseScriptReturn(run.result);
  const suffix =
    normalised.message === undefined ? "" : `: ${truncate(normalised.message)}`;
  return normalised.success
    ? `Returned success: true${suffix}`
    : `Returned success: false${suffix}, so the run fails`;
}

/**
 * A collector script test run as the shared `ResultEnvelope`:
 *
 * - verdict `transportFailure` for a timeout or a script that could not
 *   complete (a real run fails before rules), `failed` for a TypeScript
 *   `success: false` (the script's own verdict), else `passed` (a shell
 *   non-zero exit is a completed run; the rules decide).
 * - sections: the "Result" fields (pickable), the raw returned value
 *   (TypeScript), then stdout and stderr as separate streams.
 */
export function collectorScriptEnvelope({
  kind,
  run,
}: {
  kind: CollectorScriptKind;
  run: CollectorScriptRun;
}): ResultEnvelope {
  const outcome = scriptRunOutcome(run);
  const fields = scriptResultFields({ kind, run });
  const reportedFailure =
    kind === "typescript" &&
    outcome === "completed" &&
    !normaliseScriptReturn(run.result).success;
  const sections: ResultSection[] = [
    {
      kind: "value",
      id: SCRIPT_RESULT_SECTION_ID,
      label: "Result",
      value: fields,
    },
  ];
  if (kind === "typescript" && run.result !== undefined) {
    sections.push({
      kind: "value",
      id: "return",
      label: "Returned value",
      value: run.result,
    });
  }
  if (run.stdout.length > 0) {
    sections.push({ kind: "stream", id: "stdout", label: "stdout", stream: "stdout", text: run.stdout });
  }
  if (run.stderr.length > 0) {
    sections.push({ kind: "stream", id: "stderr", label: "stderr", stream: "stderr", text: run.stderr });
  }
  return {
    verdict:
      outcome === "completed"
        ? reportedFailure
          ? "failed"
          : "passed"
        : "transportFailure",
    summary: scriptRunSummary({ kind, run }),
    durationMs: run.durationMs,
    sections,
    assertable: RESULT_FIELDS[kind].map((field) => ({
      ...field,
      sectionId: SCRIPT_RESULT_SECTION_ID,
    })),
  };
}

// ─── Sample context ─────────────────────────────────────────────────────────

/**
 * Placeholder check/system/environment for the auto-seeded sample. A test
 * run has no real assignment, so stable example values stand in for
 * `context.check` / `context.system` / `context.environment` (and the
 * matching `$CHECKSTACK_*` shell variables).
 */
export const SAMPLE_RUN_CONTEXT: CollectorTestRunContextDto = {
  check: { id: "test-check", name: "Test check", intervalSeconds: 60 },
  system: { id: "test-system", name: "Test system", metadata: {} },
  environment: { id: "test-environment", name: "Production", fields: {} },
};

/**
 * The auto-seeded sample context JSON: the collector's live config (minus
 * the script itself, which the panel sends separately) plus the placeholder
 * run context. There is no replay from a past run (runs do not store the
 * script or config).
 */
export function seedSampleContext({
  config,
}: {
  config: Record<string, unknown>;
}): string {
  const { script: _script, ...rest } = config;
  return JSON.stringify({ config: rest, ...SAMPLE_RUN_CONTEXT }, null, 2);
}

const SampleContextSchema = CollectorTestRunContextSchema.extend({
  config: z.record(z.string(), z.unknown()).optional(),
});

/** String-valued entries of a loosely typed record (shell env vars). */
function stringRecord(value: unknown): Record<string, string> | undefined {
  const parsed = z.record(z.string(), z.unknown()).safeParse(value);
  if (!parsed.success) return undefined;
  const entries = Object.entries(parsed.data).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export type BuildScriptTestInputResult =
  | { ok: true; input: CollectorScriptTestInputDto }
  | { ok: false; error: string };

/**
 * Build the `testCollectorScript` input from the editor state, mirroring
 * what a real run passes: the shell `env` and working directory from the
 * collector config, the declared secret env (placeholders or the operator's
 * test overrides; real secrets are never resolved in a test) and the
 * collector's own timeout, capped at {@link SCRIPT_TEST_MAX_TIMEOUT_MS}.
 * A malformed sample is reported, not thrown.
 */
export function buildScriptTestInput({
  kind,
  script,
  config,
  sampleContext,
  secretEnv,
  secretOverrides,
}: {
  kind: CollectorScriptKind;
  script: string;
  config: Record<string, unknown>;
  sampleContext: string;
  secretEnv?: Record<string, string>;
  secretOverrides?: Record<string, string>;
}): BuildScriptTestInputResult {
  let raw: unknown = {};
  if (sampleContext.trim().length > 0) {
    try {
      raw = JSON.parse(sampleContext);
    } catch (error) {
      return {
        ok: false,
        error: `Sample context is not valid JSON: ${extractErrorMessage(error)}`,
      };
    }
  }
  const parsed = SampleContextSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` at ${issue.path.join(".")}` : "";
    return {
      ok: false,
      error: `Sample context is invalid${where}: ${issue?.message ?? "unexpected shape"}`,
    };
  }
  const { config: sampleConfig, ...runContext } = parsed.data;
  const timeout = config.timeout;
  const timeoutMs =
    typeof timeout === "number" && Number.isFinite(timeout)
      ? Math.min(Math.max(Math.round(timeout), 100), SCRIPT_TEST_MAX_TIMEOUT_MS)
      : SCRIPT_TEST_MAX_TIMEOUT_MS;
  const env = kind === "shell" ? stringRecord(config.env) : undefined;
  const cwd = config.cwd;
  // A templated cwd (`{{ environment.workdir }}`) is only rendered for a
  // real run; the test falls back to the runner's default directory.
  const workingDirectory =
    kind === "shell" && typeof cwd === "string" && cwd.length > 0 && !cwd.includes("{{")
      ? cwd
      : undefined;
  return {
    ok: true,
    input: {
      kind,
      script,
      config: sampleConfig ?? {},
      runContext,
      timeoutMs,
      ...(env ? { env } : {}),
      ...(workingDirectory ? { workingDirectory } : {}),
      ...(secretEnv && Object.keys(secretEnv).length > 0 ? { secretEnv } : {}),
      ...(secretOverrides ? { secretOverrides } : {}),
    },
  };
}

/** The run shown when the input could not be built (bad sample JSON). */
export function invalidInputRun(error: string): CollectorScriptRun {
  return { stdout: "", stderr: "", durationMs: 0, timedOut: false, error };
}
