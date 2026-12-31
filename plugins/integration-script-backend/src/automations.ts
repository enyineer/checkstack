/**
 * Script-plugin automation actions.
 *
 * Two distinct actions, intentionally kept apart because the editor,
 * runtime, security boundary, and result shape all differ:
 *
 *   - `run_shell` — POSIX sh via `defaultShellScriptRunner` (`sh -c`).
 *     Operator authors a shell script in the Monaco shell editor.
 *     Produces `shell.result` (`{ exitCode, stdout, stderr, ... }`).
 *
 *   - `run_script` — TypeScript/JavaScript via `defaultEsmScriptRunner`
 *     (a fresh Bun subprocess with a curated env). Operator authors an
 *     ES module in the Monaco TS editor; the default export receives a
 *     `context` with the trigger payload and returns `{ id }` (or
 *     anything JSON-serializable). Produces `script.result`
 *     (`{ result, stdout, stderr, ... }`).
 *
 * Replaces the legacy `shellProvider.deliver` / `scriptProvider.deliver`.
 * Templates inside `config.script` are expanded by the dispatch engine
 * before `execute` runs.
 */
import { defaultEsmScriptRunner, defaultShellScriptRunner, surfaceRunDowngrades, type EffectiveSandbox, type EsmScriptRunner, type ShellScriptRunner } from "@checkstack/backend-api/sandbox";
import { defineAction, defineArtifactType } from "@checkstack/automation-backend-api";
import { z } from "zod";
import {
  coreServices,
  requestTimeoutMs,
  type ServiceRef,
  EMPTY_MASKING_CONTEXT,
  type SecretMaskingContext,
} from "@checkstack/backend-api";
import type { ActionRunScope, DefinedActionOf } from "@checkstack/automation-backend-api";
import type { ScriptPackageRoot } from "@checkstack/script-packages-backend-api";
import {
  extractErrorMessage,
  SYSTEM_ACTOR,
  configNumber,
  configString,
  Versioned,
  withConfigMeta,
  migrationChain,
  type Actor,
  type Logger,
} from "@checkstack/common";
import { secretEnvMappingSchema } from "@checkstack/secrets-common";
import { flattenScopeToShellEnv } from "./script-env";

/**
 * `getService` shape an action's `execute` receives (mirrors the
 * automation `ActionExecutionContext`). The resolver is looked up at run
 * time so the action factory stays dependency-free and unit-testable.
 */
type GetService = <T>(ref: ServiceRef<T>) => Promise<T>;

/**
 * Resolve a consumer's least-privilege `secretEnv` allowlist into the env
 * to inject + a run-scoped masking context. Decision 5 (least-privilege):
 * ONLY the secrets the consumer declared are resolved; nothing ambient.
 *
 * Returns an empty injection + no-op masking context when no `secretEnv`
 * is declared. Throws (propagated to a clear run failure) if a referenced
 * secret can't resolve — a run never proceeds silently without a required
 * secret.
 */
async function resolveRunSecrets({
  secretEnv,
  getService,
}: {
  secretEnv: Record<string, string> | undefined;
  getService: GetService;
}): Promise<{ env: Record<string, string>; masking: SecretMaskingContext }> {
  if (!secretEnv || Object.keys(secretEnv).length === 0) {
    return { env: {}, masking: EMPTY_MASKING_CONTEXT };
  }
  const { resolver } = await getService(coreServices.secrets);
  return resolver.resolveForRun({ secretEnv });
}

/** Surface any per-run sandbox downgrade through the action's logger (§5.7). */
function surfaceSandbox({
  logger,
  effective,
}: {
  logger: Logger;
  effective: EffectiveSandbox | undefined;
}): void {
  surfaceRunDowngrades({ logger, effective });
}

/**
 * Fallback scope for the (test-only) case where `execute` is invoked
 * without one. At run time the dispatch engine always supplies a real
 * scope.
 */
const EMPTY_SCOPE: ActionRunScope = {
  trigger: { id: "", event: "", actor: SYSTEM_ACTOR, payload: {} },
  artifacts: {},
  vars: {},
};

// ─── Shell action ──────────────────────────────────────────────────────────

export const shellRunConfigSchema = z.object({
  script: configString({
    "x-editor-types": ["shell"],
    "x-script-testable": true,
    "x-help": {
      summary: "The shell commands to run (POSIX sh, not bash). A non-zero exit code fails the step.",
      details:
        "{{ }} templates are NOT filled in here. Read run data from $CHECKSTACK_* variables instead: type $ for the list. Output is captured for later steps as artifacts.<actionId>.shell_result.stdout.",
      example: 'echo "Restarting $CHECKSTACK_TRIGGER_PAYLOAD_SYSTEMID"',
    },
  })
    .max(1_000_000)
    .describe("Shell script to run (POSIX sh, not bash)"),
  env: withConfigMeta(
    {
      schema: z
        .record(z.string().max(128), configString({}).max(65_536))
        .refine((value) => Object.keys(value).length <= 200, {
          message: "At most 200 environment variables are allowed",
        }),
      meta: {
        "x-help": {
          summary: "Extra variables the script can read, as JSON with names and values.",
          details:
            "Unlike the script itself, values here DO accept {{ }} templates, which makes this the place to hand a computed value to the script. Use the secret mapping below for passwords and tokens, never this field.",
          example: '{ "TARGET_HOST": "{{ trigger.payload.systemName }}.internal" }',
        },
      },
    },
  )
    .optional()
    .describe(
      "Extra environment variables — keys must be uppercase shell-safe identifiers.",
    ),
  secretEnv: withConfigMeta({
    schema: secretEnvMappingSchema,
    meta: {
      "x-secret-env": true,
      "x-help": {
        summary: "Gives the script only the secrets it needs, as environment variables.",
        details:
          "Choose a variable name and a secret from Settings. The value exists for this run only and is replaced by **** if the script prints it.",
        example: "API_TOKEN -> deploy_token, read as $API_TOKEN",
      },
    },
  })
    .optional()
    .describe(
      "Map environment variables to secrets. Pick a secret by name; its value is injected as $<ENV_NAME> for this run only. Secret values are masked out of the captured output.",
    ),
  workingDirectory: configString({
    "x-help": {
      summary: "The folder the script starts in. Leave empty for a fresh temporary folder.",
      details:
        "Use an absolute path. The folder must exist on the machine that runs the script. With filesystem confinement on, only a system folder such as /usr or /etc can be used. For any other folder the script starts in the temporary folder and the step says so.",
      example: "/opt/deploy",
    },
  })
    .max(4096)
    .optional()
    .describe("Working directory for script execution"),
  timeout: configNumber({
    "x-help": {
      summary: "How long the script may run, in milliseconds, before it is stopped and the step fails.",
      example: "60000",
    },
  })
    .min(1000)
    .max(300_000)
    .default(30_000)
    .describe("Maximum execution time in milliseconds"),
});

export type ShellRunConfig = z.infer<typeof shellRunConfigSchema>;

/**
 * v1 -> v2: drop the removed `sandbox` key.
 *
 * Early `run_shell` / `run_script` configs carried a per-action `sandbox`
 * override; the OS-level sandbox is now GLOBAL-only (the runner resolves
 * the active policy) so the field was removed from the schema. Stored
 * configs nested in an automation `definition` are UNVERSIONED, so on read
 * we assume v1 and run this migration: the stale `sandbox` key is stripped
 * before validation, fixing the editor's spurious "Unrecognized key:
 * sandbox" error. The drop is idempotent — a fresh config without the key
 * is unchanged.
 */
function dropSandboxChain<TConfig extends object>({
  example,
}: {
  example: TConfig & { sandbox?: unknown };
}) {
  // v1 is the current shape plus the removed key; v2 is the current shape.
  return migrationChain<TConfig & { sandbox?: unknown }>({
    examples: [example],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description: "Drop the removed per-action `sandbox` override key",
    migrate: ({ sandbox: _sandbox, ...rest }): Omit<TConfig, "sandbox"> => rest,
  });
}

const shellResultDataSchema = z.object({
  exitCode: z.number().int(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number().int().nonnegative().optional(),
  timedOut: z.boolean(),
  notice: z.string().optional(),
});

export type ShellResultArtifact = z.infer<typeof shellResultDataSchema>;

export const shellResultArtifactType = defineArtifactType({
  id: "shell_result",
  label: "Shell script result",
  description: "Exit code + stdout + stderr from a `sh -c` run",
  schema: shellResultDataSchema,
});

export interface ShellActionDeps {
  /**
   * Shell runner. Defaults to `defaultShellScriptRunner`; tests inject
   * a mock so the action can be exercised without spawning a real `sh`
   * subprocess.
   */
  runner?: ShellScriptRunner;
}

export function createShellRunAction(
  deps: ShellActionDeps = {},
): DefinedActionOf<ShellRunConfig, ShellResultArtifact> {
  const runner = deps.runner ?? defaultShellScriptRunner;
  return defineAction({
    id: "run_shell",
    // No `dryRun` on purpose: running a script IS its side effect, and the
    // editor hides the generic "Test this step" panel for actions with a code
    // editor (`hasCodeEditor` in automation-frontend's action-leaf-cards.tsx).
    // These steps have their own sandboxed test panel (`testScript`), which
    // runs the code against a fake context and shows its output.
    label: "Run shell script",
    description: "Run a shell script (POSIX sh) and capture its output",
    category: "Script",
    icon: "Terminal",
    config: new Versioned({
      version: 2,
      schema: shellRunConfigSchema,
      migrations: dropSandboxChain<z.input<typeof shellRunConfigSchema>>({
        example: { script: "echo hello", sandbox: "strict" },
      }),
    }),
    produces: shellResultArtifactType,
    execute: async ({ config, logger, scope = EMPTY_SCOPE, getService }) => {
      const startedAt = Date.now();
      // Resolve the declared least-privilege secret allowlist into env +
      // a run-scoped masking context. Throws clearly if a secret is
      // missing, so a run never proceeds without a required secret.
      let secretEnv: Record<string, string>;
      let masking: SecretMaskingContext;
      try {
        const resolved = await resolveRunSecrets({
          secretEnv: config.secretEnv,
          getService,
        });
        secretEnv = resolved.env;
        masking = resolved.masking;
      } catch (error) {
        const message = extractErrorMessage(error);
        logger.error(`Secret resolution failed: ${message}`);
        return { ok: false, error: `Secret error: ${message}` };
      }
      try {
        // The OS-level sandbox is GLOBAL-only: the runner resolves the active
        // policy itself (durable cluster default, or fail-closed). No per-action
        // override is accepted; the runner still returns its effective report.
        const raw = await runner.run({
          script: config.script,
          // Run context is exposed as `$CHECKSTACK_*` env vars (not
          // `{{ }}` templates). The operator's own `config.env` then the
          // resolved secret env are layered on top; secrets win last so a
          // declared secret can't be shadowed by a plain env entry.
          env: {
            ...flattenScopeToShellEnv(scope),
            ...config.env,
            ...secretEnv,
          },
          cwd: config.workingDirectory,
          timeoutMs: config.timeout,
        });
        // Surface any per-run sandbox downgrade (degrade-surfaces-never-hides).
        surfaceSandbox({ logger, effective: raw.sandbox });
        if (raw.notice !== undefined) logger.warn(raw.notice);
        const notice = raw.notice === undefined ? {} : { notice: raw.notice };
        // Mask captured output at the boundary before logging / persisting.
        const result = {
          ...raw,
          stdout: masking.maskText(raw.stdout),
          stderr: masking.maskText(raw.stderr),
        };
        const durationMs = Date.now() - startedAt;

        if (result.timedOut) {
          logger.error("Shell script execution timed out");
          return {
            ok: false,
            error: "Shell script execution timed out",
            artifact: {
              exitCode: -1,
              stdout: result.stdout,
              stderr: result.stderr,
              ...notice,
              durationMs,
              timedOut: true,
            },
          };
        }

        if (result.exitCode !== 0) {
          const errSnippet = (result.stderr || result.stdout).slice(0, 500);
          logger.error(
            `Shell script exited with ${result.exitCode}: ${errSnippet}`,
          );
          return {
            ok: false,
            error: `Shell script exited with code ${result.exitCode}: ${errSnippet}`,
            artifact: {
              exitCode: result.exitCode,
              stdout: result.stdout,
              stderr: result.stderr,
              ...notice,
              durationMs,
              timedOut: false,
            },
          };
        }

        const firstLine = result.stdout.split("\n")[0]?.slice(0, 100);
        logger.debug(
          `Shell script ran (${durationMs}ms): ${firstLine ?? ""}`,
        );
        return {
          ok: true,
          externalId: firstLine || undefined,
          artifact: {
            exitCode: result.exitCode,
            stdout: result.stdout,
            stderr: result.stderr,
            ...notice,
            durationMs,
            timedOut: false,
          },
        };
      } catch (error) {
        const message = extractErrorMessage(error);
        logger.error(`Shell script execution failed: ${message}`);
        return {
          ok: false,
          error: `Execution error: ${message}`,
        };
      }
    },
  });
}

export const shellRunAction = createShellRunAction();

// ─── ESM-script action ─────────────────────────────────────────────────────

export const scriptRunConfigSchema = z.object({
  script: configString({
    "x-editor-types": ["typescript"],
    "x-script-testable": true,
    "x-help": {
      summary: "A module whose default export receives context and returns a result.",
      details:
        "Read run data from context.trigger.payload and context.artifacts; {{ }} templates are NOT filled in here. Later steps read the return value as artifacts.<actionId>.script_result.result.",
      example: "export default async (context) => ({ id: context.trigger.payload.systemId })",
    },
  })
    .max(1_000_000)
    .describe(
    "TypeScript/JavaScript module to execute. Default-export an async function that receives `context` and returns a JSON-serializable value (e.g. `{ id }`). The Monaco editor for this field consumes `generateAutomationContextTypes` from `@checkstack/automation-frontend` so `context.trigger.payload` is typed as a discriminated union over the automation's subscribed triggers.",
  ),
  secretEnv: withConfigMeta({
    schema: secretEnvMappingSchema,
    meta: {
      "x-secret-env": true,
      "x-help": {
        summary: "Gives the script only the secrets it needs, as environment variables.",
        details:
          "Choose a variable name and a secret from Settings. The value exists for this run only and is replaced by **** if it appears in the output or the return value.",
        example: "API_TOKEN -> deploy_token, read as process.env.API_TOKEN",
      },
    },
  })
    .optional()
    .describe(
      "Map environment variables to secrets. Pick a secret by name; its value is injected as `process.env.<ENV_NAME>` for this run only. Secret values are masked out of the captured output and the return value.",
    ),
  timeout: withConfigMeta({
    schema: requestTimeoutMs(),
    meta: {
      "x-help": {
        summary: "How long the script may run, in milliseconds, before it is stopped and the step fails.",
        example: "15000",
      },
    },
  }).describe("Maximum execution time in milliseconds"),
});

export type ScriptRunConfig = z.infer<typeof scriptRunConfigSchema>;

const scriptResultDataSchema = z.object({
  result: z.unknown().optional(),
  externalId: z.string().optional(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number().int().nonnegative().optional(),
  timedOut: z.boolean(),
});

export type ScriptResultArtifact = z.infer<typeof scriptResultDataSchema>;

export const scriptResultArtifactType = defineArtifactType({
  id: "script_result",
  label: "Script result",
  description:
    "Return value + stdout + stderr from a Bun-subprocess ESM script run",
  schema: scriptResultDataSchema,
});

/**
 * Context object exposed to user scripts as `globalThis.context`. Kept
 * small and stable — anything beyond `trigger` and `automation` should
 * be reached via `fetch` / standard library, not piped in here.
 *
 * At runtime `trigger.payload` is `Record<string, unknown>` because the
 * runner can't know ahead of time which trigger schema applies; the
 * **editor**, however, narrows it. The Monaco editor for the `script`
 * field calls `generateAutomationContextTypes` from
 * `@checkstack/automation-frontend`, which inspects the automation's
 * subscribed triggers and emits a discriminated-union declaration for
 * `context.trigger` — so the operator gets autocomplete for the right
 * payload shape inside the editor while the runtime stays schema-free.
 */
export interface ScriptContext {
  /** The trigger event that started this automation run. */
  trigger: {
    /** Which of the automation's triggers fired. */
    id: string;
    /** Who or what caused the event. */
    actor: Actor;
    /** Fully qualified trigger event id (e.g. `incident.created`). */
    event: string;
    /**
     * Trigger payload — exactly as the trigger emitted it.
     *
     * Runtime type is `Record<string, unknown>`; the editor type is
     * generated per-automation from the subscribed triggers' payload
     * schemas.
     */
    payload: Record<string, unknown>;
  };
  /**
   * Artifacts produced by upstream actions in this run, keyed by artifact
   * type (`jira.issue`) and by producing-action id. Runtime type is
   * `Record<string, unknown>`; the editor narrows it from the upstream
   * actions' `produces`.
   */
  artifacts: Record<string, unknown>;
  /** Variables declared upstream via `variables` actions. */
  var: Record<string, unknown>;
  /**
   * Present only when this action runs inside a `repeat` block: the
   * current iteration index and (for `for_each`) the current item.
   */
  repeat?: { index: number; item?: unknown };
  /** Identity of the automation run, useful for log correlation. */
  automation: {
    runId: string;
    automationId: string;
    contextKey: string | null;
  };
}

function extractExternalId(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return;
  const obj = value as Record<string, unknown>;
  // `externalId` is what scripts written before 1.0 return; they are stored in
  // automations and must keep reporting their reference.
  const candidate = obj.id ?? obj.externalId;
  if (typeof candidate === "string") return candidate;
  if (typeof candidate === "number") return String(candidate);
  return;
}

export interface ScriptActionDeps {
  /**
   * ESM script runner. Defaults to `defaultEsmScriptRunner`; tests
   * inject a mock so the action can be exercised without spawning a
   * real Bun subprocess.
   */
  runner?: EsmScriptRunner;
  /**
   * Resolves the managed npm-package resolution root for THIS run. Wired by
   * the plugin (which has DB access). When omitted, no package resolution
   * is attempted (today's behavior). `notReady` fails the run with a clear
   * error instead of running against a stale / empty tree.
   */
  getResolutionRoot?: () => Promise<ScriptPackageRoot>;
}

export function createScriptRunAction(
  deps: ScriptActionDeps = {},
): DefinedActionOf<ScriptRunConfig, ScriptResultArtifact> {
  const runner = deps.runner ?? defaultEsmScriptRunner;
  return defineAction({
    id: "run_script",
    // No `dryRun` on purpose: running a script IS its side effect, and the
    // editor hides the generic "Test this step" panel for actions with a code
    // editor (`hasCodeEditor` in automation-frontend's action-leaf-cards.tsx).
    // These steps have their own sandboxed test panel (`testScript`), which
    // runs the code against a fake context and shows its output.
    label: "Run script (TypeScript)",
    description:
      "Run a TypeScript or JavaScript module, protected by the script safety settings",
    category: "Script",
    icon: "Code",
    config: new Versioned({
      version: 2,
      schema: scriptRunConfigSchema,
      migrations: dropSandboxChain<z.input<typeof scriptRunConfigSchema>>({
        example: { script: "export default () => 1;", sandbox: "strict" },
      }),
    }),
    produces: scriptResultArtifactType,
    execute: async ({
      config,
      logger,
      runId,
      automationId,
      contextKey,
      scope = EMPTY_SCOPE,
      getService,
    }) => {
      const startedAt = Date.now();
      const scriptContext: ScriptContext = {
        trigger: scope.trigger,
        artifacts: scope.artifacts,
        var: scope.vars,
        ...(scope.repeat ? { repeat: scope.repeat } : {}),
        automation: { runId, automationId, contextKey },
      };
      // Resolve the managed npm-package root for this run. `none` -> unset
      // (no packages configured); `notReady` -> fail clearly (syncing);
      // `ready` -> point the runner at the materialized tree.
      const rootStatus = await deps.getResolutionRoot?.();
      if (rootStatus?.mode === "notReady") {
        logger.error(rootStatus.reason);
        return { ok: false, error: rootStatus.reason };
      }
      const resolutionRoot =
        rootStatus?.mode === "ready" ? rootStatus.root : undefined;
      // Resolve the declared least-privilege secret allowlist into env +
      // a run-scoped masking context (memory-only; throws clearly on a
      // missing required secret).
      let secretEnv: Record<string, string>;
      let masking: SecretMaskingContext;
      try {
        const resolved = await resolveRunSecrets({
          secretEnv: config.secretEnv,
          getService,
        });
        secretEnv = resolved.env;
        masking = resolved.masking;
      } catch (error) {
        const message = extractErrorMessage(error);
        logger.error(`Secret resolution failed: ${message}`);
        return { ok: false, error: `Secret error: ${message}` };
      }
      try {
        // The OS-level sandbox is GLOBAL-only: the runner resolves the active
        // policy itself (durable cluster default, or fail-closed). No per-action
        // override is accepted; the runner still returns its effective report.
        const raw = await runner.run({
          script: config.script,
          context: scriptContext,
          timeoutMs: config.timeout,
          helperModuleName: "@checkstack/sdk/integration",
          helperFunctionName: "defineIntegration",
          // Inject the resolved secrets as process.env for THIS run only.
          ...(Object.keys(secretEnv).length > 0 ? { env: secretEnv } : {}),
          ...(resolutionRoot ? { resolutionRoot } : {}),
        });
        // Surface any per-run sandbox downgrade (degrade-surfaces-never-hides).
        surfaceSandbox({ logger, effective: raw.sandbox });
        // Mask captured output at the boundary (stdout/stderr go to logs,
        // result + stdout/stderr to the persisted artifact). A script that
        // echoes a secret it was given is redacted here too.
        const execResult = {
          ...raw,
          stdout: masking.maskText(raw.stdout),
          stderr: masking.maskText(raw.stderr),
          ...(raw.error === undefined
            ? {}
            : { error: masking.maskText(raw.error) }),
          ...(raw.result === undefined
            ? {}
            : { result: masking.maskDeep(raw.result) }),
        };
        const durationMs = Date.now() - startedAt;

        if (execResult.stdout.length > 0) {
          for (const line of execResult.stdout.split("\n")) {
            if (line.length > 0) logger.debug(`Script log: ${line}`);
          }
        }
        if (execResult.stderr.length > 0) {
          for (const line of execResult.stderr.split("\n")) {
            if (line.length > 0) logger.error(`Script stderr: ${line}`);
          }
        }

        if (execResult.timedOut) {
          logger.error("Script execution timed out");
          return {
            ok: false,
            error: "Script execution timed out",
            artifact: {
              stdout: execResult.stdout,
              stderr: execResult.stderr,
              durationMs,
              timedOut: true,
            },
          };
        }

        if (execResult.error !== undefined) {
          logger.error(`Script execution failed: ${execResult.error}`);
          return {
            ok: false,
            error: `Script error: ${execResult.error}`,
            artifact: {
              stdout: execResult.stdout,
              stderr: execResult.stderr,
              durationMs,
              timedOut: false,
            },
          };
        }

        const externalId = extractExternalId(execResult.result);
        logger.debug(
          `Script ran (${durationMs}ms)${externalId ? `: id=${externalId}` : ""}`,
        );
        return {
          ok: true,
          externalId,
          artifact: {
            result: execResult.result,
            externalId,
            stdout: execResult.stdout,
            stderr: execResult.stderr,
            durationMs,
            timedOut: false,
          },
        };
      } catch (error) {
        const message = extractErrorMessage(error);
        logger.error(`Script execution failed: ${message}`);
        return {
          ok: false,
          error: `Execution error: ${message}`,
        };
      }
    },
  });
}

export const scriptRunAction = createScriptRunAction();
