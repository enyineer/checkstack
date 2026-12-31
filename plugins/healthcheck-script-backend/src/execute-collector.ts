import { z } from "zod";
import {
  defineCollectorResult,
  Versioned,
  configString,
  withConfigMeta,
  migrationChain,
} from "@checkstack/common";
import {
  MAX_SCRIPT_CHARS,
  MAX_PATH_CHARS,
  MAX_KEY_CHARS,
  MAX_VALUE_CHARS,
  maxEntries,
} from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeRate,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  type InferAggregatedResult,
  type CollectorRunContext,
  quoteInstanceValue,
  firstScriptLine,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultBoolean,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import {
  scriptTransportPlugin,
  type ScriptTransportClient,
} from "./transport-client";
import {
  secretEnvMappingSchema,
  maskScriptRunOutput,
} from "@checkstack/secrets-common";
import {
  CHECKSTACK_ENV_ID,
  CHECKSTACK_ENV_NAME,
  CHECKSTACK_SYSTEM_ID,
  CHECKSTACK_SYSTEM_NAME,
  buildEnvironmentShellEnv,
  buildSystemShellEnv,
} from "./shell-env";

// ============================================================================
// RUN-CONTEXT ENV INJECTION
// ============================================================================
//
// Reserved env var names exposing curated run-context metadata to the
// shell script. These mirror the automation `CHECKSTACK_` shell
// convention; intentionally NOT imported from automation-common to keep
// this plugin's dependency surface minimal.

const CHECKSTACK_CHECK_ID = "CHECKSTACK_CHECK_ID";
const CHECKSTACK_CHECK_NAME = "CHECKSTACK_CHECK_NAME";
const CHECKSTACK_CHECK_INTERVAL_SECONDS = "CHECKSTACK_CHECK_INTERVAL_SECONDS";

/**
 * Map curated run-context metadata to the reserved `CHECKSTACK_*` env
 * vars exposed to the shell script. The system's custom fields are exposed as
 * `CHECKSTACK_SYSTEM_<KEY>` vars; when the run carries a resolved environment
 * (post-fan-out), its id, name, and each custom field are additionally exposed
 * as `CHECKSTACK_ENV_*` vars. The structural id/name vars are spread AFTER the
 * custom fields so they always win (the field builder also guards these
 * reserved names, so this is belt-and-suspenders).
 */
function runContextEnv(ctx: CollectorRunContext): Record<string, string> {
  return {
    [CHECKSTACK_CHECK_ID]: ctx.check.id,
    [CHECKSTACK_CHECK_NAME]: ctx.check.name,
    [CHECKSTACK_CHECK_INTERVAL_SECONDS]: String(ctx.check.intervalSeconds),
    ...buildSystemShellEnv(ctx.system.metadata ?? {}),
    [CHECKSTACK_SYSTEM_ID]: ctx.system.id,
    [CHECKSTACK_SYSTEM_NAME]: ctx.system.name,
    ...(ctx.environment
      ? {
          ...buildEnvironmentShellEnv(ctx.environment.fields),
          [CHECKSTACK_ENV_ID]: ctx.environment.id,
          [CHECKSTACK_ENV_NAME]: ctx.environment.name,
        }
      : {}),
  };
}

// ============================================================================
// LEGACY CONFIG (v1) — migration narrowing helpers
// ============================================================================
//
// The migrate input is `unknown` per the versioning chain, so narrowing is
// done with `typeof`/`in` guards (no casts).

/** Type guard: the migrate input is a plain object whose keys can be probed. */
function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === "object" && data !== null;
}

/** Read the v1 `command` string from a config blob. */
function readCommand(data: Record<string, unknown>): string {
  return typeof data.command === "string" ? data.command : "";
}

/** Read the v1 `args` string[] from a config blob (missing => empty). */
function readArgs(data: Record<string, unknown>): string[] {
  const value = data.args;
  return Array.isArray(value)
    ? value.filter((arg): arg is string => typeof arg === "string")
    : [];
}

/** Read an optional `cwd` string from a config blob. */
function readCwd(data: Record<string, unknown>): string | undefined {
  return typeof data.cwd === "string" ? data.cwd : undefined;
}

/** Read an optional `env` string->string record from a config blob. */
function readEnv(
  data: Record<string, unknown>,
): Record<string, string> | undefined {
  const value = data.env;
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return Object.fromEntries(entries);
}

/** Read a numeric `timeout` field from a config blob (default 30s). */
function readTimeout(data: Record<string, unknown>): number {
  return typeof data.timeout === "number" ? data.timeout : 30_000;
}

/**
 * Quote an arg for the shell when migrating a v1 command+args pair into a
 * single v2 script. Bare identifiers are passed through untouched; anything
 * else gets single-quoted with embedded quotes escaped.
 */
function shellQuote(arg: string): string {
  if (arg === "") return "''";
  if (/^[A-Za-z0-9_\-./=:@%+]+$/.test(arg)) return arg;
  // POSIX single-quote escape: close, emit an escaped quote, reopen.
  return `'${arg.replaceAll("'", String.raw`'\''`)}'`;
}

// ============================================================================
// CONFIGURATION SCHEMA (v2)
// ============================================================================

const executeConfigSchemaV2 = z.object({
  // Deliberately NOT `x-templatable`: rendering `{{ environment.* }}` into the
  // shell source would splice env-field values into executed code (a shell
  // injection surface). Per-environment data reaches the script safely via the
  // reserved `CHECKSTACK_ENV_*` env vars (see `runContextEnv`), which are
  // exposed as shell variables, not interpolated into the source.
  script: configString({
    "x-editor-types": ["shell"],
    "x-script-testable": true,
  })
    .max(MAX_SCRIPT_CHARS)
    .describe(
      "Shell script source. Executed via `sh -c`, so pipes, redirects, `if`/`for`/`while`, variable expansion, command substitution etc. all work. The exit code is recorded as the `exitCode` metric (the default rule `exitCode equals 0` fails any other code); a script that cannot start or times out fails the run.",
    ),
  // Templatable: a per-environment working directory (e.g.
  // `{{ environment.workdir }}`) so one check config fans out across N
  // environments. This is a plain path VALUE substitution - unlike the `script`
  // body (see below), rendering it cannot inject executable shell code.
  cwd: configString({ "x-templatable": true })
    .max(MAX_PATH_CHARS)
    .optional()
    .describe(
      "Folder the script runs in (defaults to a fresh temporary folder). With filesystem confinement on, only a system folder such as /usr or /etc can be used. For any other folder the script starts in the temporary folder and the run says so.",
    )
    .meta({ title: "Working directory" }),
  env: maxEntries({
    schema: z.record(
      z
        .string()
        .min(1)
        .max(MAX_KEY_CHARS)
        .describe("Environment variable name"),
      z.string().max(MAX_VALUE_CHARS).describe("Environment variable value"),
    ),
  })
    .optional()
    .describe(
      "Extra environment variables for the script. Added on top of the few safe variables every script gets (PATH, HOME, ...); the rest of the server's environment is not passed on.",
    )
    .meta({ title: "Environment variables" }),
  secretEnv: withConfigMeta({
    schema: maxEntries({ schema: secretEnvMappingSchema }),
    meta: {
      "x-secret-env": true,
    },
  })
    .optional()
    .describe(
      'Secrets passed to the script as environment variables, e.g. { "API_TOKEN": "${{ secrets.token }}" }. Only the named secrets are read, for this run only (process.env.API_TOKEN / $API_TOKEN); a satellite receives them over its encrypted channel and never stores them. Their values are hidden in the run output.',
    )
    .meta({ title: "Secret environment variables" }),
  timeout: z
    .number()
    .int()
    .min(100)
    .max(300_000)
    .default(30_000)
    .describe(
      "How long the script may run before it is stopped and the run fails, in milliseconds",
    )
    .meta({ title: "Script timeout" }),
});

export type ExecuteConfig = z.infer<typeof executeConfigSchemaV2>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const executeResultSchema = healthResultSchema({
  exitCode: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Exit code",
    // Exit codes are arbitrary integers (0, 1, 2, 127, -1, ...) with no
    // stable distribution; the pass/fail signal they carry is already
    // covered by `success`. Charting it stays useful; alerting on it just
    // double-fires (and flaps for scripts that vary their nonzero codes).
    "x-anomaly-enabled": false,
    "x-chart-priority": 20,
    "x-chart-good-direction": "down",
  }),
  stdout: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Standard output",
    "x-anomaly-enabled": false,
  }),
  stderr: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Standard error",
    "x-anomaly-enabled": false,
  }),
  notice: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Note",
    "x-anomaly-enabled": false,
  }).optional(),
  executionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Run time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Err wider than the default band: only sustained, materially-larger
    // run times should alert, not normal jitter.
    "x-anomaly-sensitivity": 2.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  success: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Success",
    "x-chart-true-label": "successful",
    "x-chart-false-label": "failing",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
  }),
  timedOut: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Timed out",
    "x-chart-true-label": "timed out",
    "x-chart-false-label": "completed in time",
    // A timeout always implies `success: false`, so alerting here on top of
    // `success` double-fires on the same incident. Keep it chartable, let
    // `success` carry the alert.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
});

export type ExecuteResult = z.infer<typeof executeResultSchema>;

// Aggregated result fields definition
const executeAggregatedFields = {
  avgExecutionTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg execution time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    // Only a real drop in availability should alert, not single-sample
    // jitter in the rate.
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};

// Type inferred from field definitions
export type ExecuteAggregatedResult = InferAggregatedResult<
  typeof executeAggregatedFields
>;

// ============================================================================
// EXECUTE COLLECTOR
// ============================================================================

/** A genuine v1 config blob: carries `command` and no `script`. */
type ExecuteConfigV1 = Record<string, unknown> & {
  command: unknown;
  script?: undefined;
};

/** The stored v1 config: a genuine v1 blob or one already in the v2 shape. */
type ExecuteConfigStoredV1 =
  ExecuteConfigV1 | z.input<typeof executeConfigSchemaV2>;

function isExecuteConfigV1(
  data: ExecuteConfigStoredV1,
): data is ExecuteConfigV1 {
  return isRecord(data) && "command" in data && !("script" in data);
}

/** What this result means to a user: assertable fields, default rules. */
export const executeResultContract = defineCollectorResult({
  schema: executeResultSchema,
  assertable: {
    exitCode: { label: "Exit code", symptom: "exited with a failure code", kind: "number" },
    stdout: { label: "Standard output", symptom: "printed unexpected output", kind: "string" },
    stderr: { label: "Standard error", symptom: "printed errors", kind: "string" },
    executionTimeMs: { label: "Run time", symptom: "ran too long", kind: "duration", unit: "ms" },
    success: { label: "Success", symptom: "reported a failure", kind: "boolean" },
    timedOut: { label: "Timed out", symptom: "ran into its time limit", kind: "boolean" },
  },
  defaults: [
    { field: "exitCode", operator: "equals", value: 0, expectedType: "number" },
  ],
});

/**
 * Shell-script execute collector.
 *
 * The user provides a shell script as a single string; we run it through
 * `sh -c`. That means anything POSIX `sh` accepts works as expected:
 *
 * ```sh
 * # Fail when 1-minute load average exceeds 0.60 (portable: Linux + macOS).
 * load=$(uptime | sed 's/.*load average[s]*: //' | awk '{print $1}' | tr -d ',')
 * awk -v l="$load" 'BEGIN { exit (l+0 > 0.60) ? 1 : 0 }'
 * ```
 *
 * The exit code is exposed as the assertable `exitCode` / `success` metric
 * (`success` is true when the exit code is 0). It does NOT hard-fail the
 * collector: add an assertion (e.g. "success is true", or "exitCode equals 0")
 * to turn a non-zero exit into an unhealthy result. Only a genuine transport
 * failure (the script could not be spawned, or it timed out) fails the
 * collector itself. stdout / stderr are captured and reported with the run.
 */
export class ExecuteCollector implements CollectorStrategy<
  ScriptTransportClient,
  ExecuteConfig,
  ExecuteResult,
  typeof executeAggregatedFields
> {
  id = "execute";
  label = "Shell script";
  instanceNoun = { singular: "script", plural: "scripts" };
  description =
    "Run a shell script and check its exit code and output";

  supportedPlugins = [scriptTransportPlugin];

  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: ExecuteConfig | undefined;
    result: ExecuteResult | undefined;
  }): string | undefined {
    const quoted = quoteInstanceValue({ value: firstScriptLine({ script: config?.script }) });
    return quoted ? `Script ${quoted}` : undefined;
  }

  config = new Versioned({
    version: 2,
    schema: executeConfigSchemaV2,
    migrations: migrationChain<ExecuteConfigStoredV1>({
      examples: [{ command: "echo", args: ["hello world"], timeout: 5000 }],
    }).step({
      fromVersion: 1,
      toVersion: 2,
      description:
        "Collapse {command, args} into a single shell script executed via `sh -c`",
      // IDEMPOTENT + HIGHEST RISK: only reshape a genuine v1 blob — one that
      // has `command` but NO `script`. An already-v2 blob carries `script`,
      // so this guard prevents fabricating `script: "undefined"` from it by
      // shell-quoting a missing `command`. Already-v2 data passes through.
      migrate: (data) => {
        if (isExecuteConfigV1(data)) {
          const parts = [readCommand(data), ...readArgs(data)].map((arg) =>
            shellQuote(arg),
          );
          return {
            script: parts.join(" "),
            cwd: readCwd(data),
            env: readEnv(data),
            timeout: readTimeout(data),
          };
        }
        return data;
      },
    }),
  });
  result = new Versioned({ version: 1, schema: executeResultSchema });
  resultContract = executeResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: executeAggregatedFields,
  });

  async execute({
    config,
    client,
    runContext,
    secretEnv,
  }: {
    config: ExecuteConfig;
    client: ScriptTransportClient;
    pluginId: string;
    runContext?: CollectorRunContext;
    secretEnv?: Record<string, string>;
  }): Promise<CollectorResult<ExecuteResult>> {
    const startTime = Date.now();

    // Merge run-context metadata under the user-supplied env, then the
    // resolved secret env on top (a declared secret env name wins, matching
    // the central action's layering). User `config.env` still wins over the
    // run-context vars.
    const env = {
      ...(runContext ? runContextEnv(runContext) : {}),
      ...config.env,
      ...secretEnv,
    };

    // The OS-level sandbox is GLOBAL-only and resolved by the runner itself
    // (durable cluster default on the core pod, or fail-closed). No per-item
    // override is sent through the transport.
    const response = await client.exec({
      script: config.script,
      cwd: config.cwd,
      env,
      timeout: config.timeout,
    });

    // Source-side masking: redact the delivered secret values from the
    // captured output BEFORE it leaves the satellite (core masks again on
    // receipt). A script echoing a secret it was given is masked here.
    const maskValues = Object.values(secretEnv ?? {});
    const masked = maskScriptRunOutput({
      output: {
        stdout: response.stdout,
        stderr: response.stderr,
        error: response.error,
      },
      values: maskValues,
    });

    const executionTimeMs = Date.now() - startTime;
    // `success` (exit code 0) and the raw `exitCode` are ASSERTABLE METRICS,
    // not a collector-failure signal. A script that ran to completion and
    // exited non-zero is a SUCCESSFUL collection: the command executed and
    // reported a result. Whether a non-zero exit makes the check unhealthy is
    // the user's decision via assertions (e.g. "exitCode equals 0", or
    // "exitCode equals 1" when a non-zero exit is the wanted state). We must
    // NOT set the `error` field on a non-zero exit, otherwise the executor
    // hard-fails the run before assertions get to decide.
    //
    // Only a genuine transport failure fails the collector: `masked.error`
    // (the script could not be spawned / a runner-level error) or `timedOut`
    // (the script could not complete within the timeout). Those propagate as
    // the collector `error`.
    const success = response.exitCode === 0 && !response.timedOut;
    const transportError = response.timedOut
      ? (masked.error ?? "The script took too long")
      : masked.error;

    return {
      result: {
        exitCode: response.exitCode,
        stdout: masked.stdout,
        stderr: masked.stderr,
        ...(response.notice === undefined ? {} : { notice: response.notice }),
        executionTimeMs,
        success,
        timedOut: response.timedOut,
      },
      error: transportError,
    };
  }

  mergeResult(
    { existing, run }: { existing: ExecuteAggregatedResult | undefined; run: HealthCheckRunForAggregation<ExecuteResult> },
  ): ExecuteAggregatedResult {
    const metadata = run.metadata;

    return {
      avgExecutionTimeMs: mergeAverage(
        { existing: existing?.avgExecutionTimeMs, value: metadata?.executionTimeMs },
      ),
      successRate: mergeRate({ existing: existing?.successRate, success: metadata?.success }),
    };
  }
}
