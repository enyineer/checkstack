import { resolveActiveSandboxPolicy } from "@checkstack/backend-api/sandbox";
import { SDK_EDITOR_BUNDLE_DTS } from "@checkstack/sdk/editor-bundle";

import {
  HealthCheckApi,
  CollectorScriptTestInputSchema,
  healthCheckAccess,
  healthcheckAiTools,
} from "@checkstack/healthcheck-common";
import {
  GetScriptContextOutputSchema,
  type ShellEnvVar,
  TestScriptInputSchema,
  TestScriptOutputSchema,
  type GetScriptContextOutput,
  type TestScriptOutput,
} from "@checkstack/ai-common";
import {
  resolveScriptContext,
  type RegisteredAiTool,
  type ScriptContextDefinition,
} from "@checkstack/ai-backend-api";
import { z } from "zod";

/**
 * Reserved `CHECKSTACK_*` env vars the shell health-check collector exposes.
 * Guarded by `shell-env-table.test.ts`, which asserts these match
 * `buildShellRunContextEnv`'s output for a representative sample.
 */
export const HEALTHCHECK_SHELL_ENV: readonly ShellEnvVar[] = [
  {
    name: "CHECKSTACK_CHECK_ID",
    description: "The health check configuration id.",
  },
  {
    name: "CHECKSTACK_CHECK_NAME",
    description: "The health check's display name (falls back to the id).",
  },
  {
    name: "CHECKSTACK_CHECK_INTERVAL_SECONDS",
    description: "The configured run interval, in seconds.",
  },
  { name: "CHECKSTACK_SYSTEM_ID", description: "The system id." },
  {
    name: "CHECKSTACK_SYSTEM_NAME",
    description: "The system's display name (falls back to the id).",
  },
  {
    name: "CHECKSTACK_SYSTEM_<FIELD>",
    description:
      "One var per system custom-field: the field key uppercased with non-alphanumeric runs collapsed to '_' (e.g. baseUrl -> CHECKSTACK_SYSTEM_BASE_URL).",
  },
  { name: "CHECKSTACK_ENV_ID", description: "The resolved environment id." },
  {
    name: "CHECKSTACK_ENV_NAME",
    description: "The resolved environment's display name.",
  },
  {
    name: "CHECKSTACK_ENV_<FIELD>",
    description:
      "One var per environment custom-field: the field key uppercased with non-alphanumeric runs collapsed to '_' (e.g. region -> CHECKSTACK_ENV_REGION).",
  },
];

/**
 * The script contexts the health-check plugin owns, contributed to the AI
 * platform through `aiScriptContextExtensionPoint`. The ids are stable: models
 * echo them in conversations.
 */
export const HEALTHCHECK_SCRIPT_CONTEXTS: readonly ScriptContextDefinition[] = [
  {
    id: "healthcheck-script",
    label: "Health-check script (TypeScript)",
    language: "typescript",
    sdkModule: "@checkstack/sdk/healthcheck",
    helper: "defineHealthCheck",
    allowsManagedPackages: true,
    starterExample: [
      'import { defineHealthCheck } from "@checkstack/sdk/healthcheck";',
      "",
      "export default defineHealthCheck(async (ctx) => {",
      '  const baseUrl = ctx.environment?.fields.baseUrl ?? "https://example.com";',
      "  const res = await fetch(`${baseUrl}/health`);",
      "  return { success: res.ok, message: `HTTP ${res.status}` };",
      "});",
    ].join("\n"),
  },
  {
    id: "healthcheck-shell",
    label: "Health-check shell script",
    language: "shell",
    allowsManagedPackages: false,
    shellEnv: HEALTHCHECK_SHELL_ENV,
    starterExample: [
      "#!/bin/sh",
      "set -eu",
      'echo "checking system $CHECKSTACK_SYSTEM_NAME"',
      "curl -fsS https://example.com/health",
    ].join("\n"),
  },
];

const HEALTHCHECK_SCRIPT_CONTEXT_BY_ID = new Map(
  HEALTHCHECK_SCRIPT_CONTEXTS.map((definition) => [definition.id, definition]),
);

/**
 * The healthcheck script-context rule that gates BOTH script tools. These are
 * single-context (healthcheck-only) tools, so the resolver gate by the
 * healthcheck configuration-manage rule is the authority - there is no
 * cross-context surface, so no in-execute context assertion is needed (the old
 * cross-context tools needed one because they fanned out to multiple plugins;
 * these only ever handle healthcheck contexts).
 */
const HEALTHCHECK_MANAGE_RULE = healthCheckAccess.configuration.manage.qualifiedId;

/** The two healthcheck script contexts this plugin's tools handle. */
const HealthcheckScriptContextSchema = z.enum([
  "healthcheck-script",
  "healthcheck-shell",
]);

export const HealthcheckGetScriptContextInputSchema = z.object({
  context: HealthcheckScriptContextSchema,
});
export type HealthcheckGetScriptContextInput = z.infer<
  typeof HealthcheckGetScriptContextInputSchema
>;

/**
 * `healthcheck.getScriptContext` - return the SDK symbols / imports / type
 * signatures for a HEALTHCHECK script context by PURE extraction from the
 * generated SDK editor bundle (the same DTS Monaco mounts). `effect: "read"` -
 * it composes a static build-time resource and persists nothing, so it
 * auto-runs in chat.
 *
 * This is a single-context (healthcheck-only) tool, so it is gated directly by
 * the healthcheck configuration-manage rule at the resolver - no in-execute
 * context assertion is needed.
 */
export function createHealthcheckGetScriptContextTool(): RegisteredAiTool<
  HealthcheckGetScriptContextInput,
  GetScriptContextOutput
> {
  return {
    id: "healthcheck.getScriptContext",
    label: "Get the health check script context",
    description:
      "Return the SDK symbols, imports and type signatures available to a health-check script in a given context (healthcheck-script, healthcheck-shell). This is the health-check counterpart of {{tool:automation.getScriptContext}}. Use it before drafting or testing a script so you import the correct module and helper and match the runtime context shape. A shell script runs under plain `sh`, not bash: use `set -eu` without `-o pipefail`, and no arrays, `[[ ]]` or `<<<`.",
    effect: "read",
    input: HealthcheckGetScriptContextInputSchema,
    output: GetScriptContextOutputSchema,
    requiredAccessRules: [HEALTHCHECK_MANAGE_RULE],
    async execute({ input }) {
      const definition = HEALTHCHECK_SCRIPT_CONTEXT_BY_ID.get(input.context);
      if (!definition) {
        throw new Error(`Unknown health-check script context: ${input.context}`);
      }
      const resolved = resolveScriptContext({
        definition,
        bundle: SDK_EDITOR_BUNDLE_DTS,
      });
      return {
        context: resolved.context,
        language: resolved.language,
        sdkModule: resolved.sdkModule,
        helper: resolved.helper,
        declarations: resolved.declarations,
        shellEnv: resolved.shellEnv ? [...resolved.shellEnv] : undefined,
        starterExample: resolved.starterExample,
        allowsManagedPackages: resolved.allowsManagedPackages,
      };
    },
  };
}

export const HealthcheckTestScriptInputSchema = TestScriptInputSchema.extend({
  context: HealthcheckScriptContextSchema,
});
export type HealthcheckTestScriptInput = z.infer<
  typeof HealthcheckTestScriptInputSchema
>;

/**
 * Resolve whether the active GLOBAL sandbox policy fell back to the fail-closed
 * profile (no provider, or the provider threw). Surfaced as `sandboxDowngraded`
 * so the model/operator NEVER gets a silent downgrade. Pure read of the same
 * global policy the runners themselves resolve, so it is pod-consistent; any
 * read failure conservatively reports a downgrade rather than masking one.
 */
async function resolveSandboxDowngraded(): Promise<boolean> {
  try {
    const { failedClosed } = await resolveActiveSandboxPolicy();
    return failedClosed;
  } catch {
    return true;
  }
}

/**
 * `healthcheck.testScript` - run a DRAFT health-check script through the
 * EXISTING fail-closed sandbox by calling `healthCheckContract.testCollectorScript`
 * via the USER-SCOPED client passed at call time, so handler-side authorization
 * is enforced exactly as a direct UI/RPC call. No model call is made, so the
 * spend ledger is untouched.
 *
 * `effect: "mutate"` - it persists nothing about platform config, but it runs code
 * the model wrote, which may reach other machines, so the operator sees the
 * script first. It counts toward the per-principal tool budget (enforced around
 * every tool call).
 *
 * This is a single-context (healthcheck-only) tool, gated directly by the
 * healthcheck configuration-manage rule at the resolver - no in-execute context
 * assertion is needed.
 *
 * Safety inherited from the RPC test path:
 *   - The fail-closed global sandbox enforces no egress / scratch FS / privilege
 *     drop; `sandboxDowngraded` surfaces a fallback so it is never silent.
 *   - This tool passes NO `secretOverrides` and NO `secretEnv`, so only
 *     `__SECRET_<NAME>__` placeholders are ever present - the model never
 *     supplies secret values.
 *   - `timeoutMs` is capped at 30s in the input (stricter than the RPC's 300s).
 */
export function createHealthcheckTestScriptTool(): RegisteredAiTool<
  HealthcheckTestScriptInput,
  TestScriptOutput
> {
  return {
    id: healthcheckAiTools.testScript.id,
    label: "Test a health check script",
    description:
      "Run a drafted health-check script in the secure fail-closed sandbox and return its result, stdout/stderr, and any error without creating any health check. This is the health-check counterpart of {{tool:automation.testScript}}. Use it to validate a draft before proposing it with {{tool:healthcheck.propose}}. A shell script's non-zero exit comes back as exitCode, not as an error: it is a result the check's rules grade (the default rule is exitCode equals 0). error is set only when the script could not start, threw, or timed out, which fails a real run before any rule. In an inline script, returning success: false fails the run with its message. Never pass real secret values; the sandbox injects placeholders only.",
    effect: "mutate",
    input: HealthcheckTestScriptInputSchema,
    output: TestScriptOutputSchema,
    requiredAccessRules: [HEALTHCHECK_MANAGE_RULE],
    async dryRun({ input }) {
      return {
        summary: `Run a drafted ${input.context.endsWith("shell") ? "shell script" : "script"} in the sandbox. No health check is saved.`,
        payload: input,
      };
    },
    async execute({ input, rpcClient }) {
      const healthCheckClient = rpcClient.forPlugin(HealthCheckApi);
      const kind =
        input.context === "healthcheck-script" ? "typescript" : "shell";
      const sandboxDowngraded = await resolveSandboxDowngraded();

      // Map the tool input -> CollectorScriptTestInputSchema, parsing the loose
      // `sampleContext` through the RPC's own schema (unknown keys are stripped,
      // types narrowed). NEVER pass secretEnv / secretOverrides: the model never
      // supplies secret values, so only placeholders can ever appear in the run.
      const rpcInput = CollectorScriptTestInputSchema.parse({
        kind,
        script: input.source,
        config: input.config,
        env: input.env,
        runContext: input.sampleContext,
        timeoutMs: input.timeoutMs,
      });
      const raw = await healthCheckClient.testCollectorScript(rpcInput);

      return {
        result: raw.result,
        stdout: raw.stdout,
        stderr: raw.stderr,
        exitCode: raw.exitCode,
        durationMs: raw.durationMs,
        timedOut: raw.timedOut,
        error: raw.error,
        sandboxDowngraded,
      };
    },
  };
}
