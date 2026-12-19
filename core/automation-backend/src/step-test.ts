import {
  SYSTEM_ACTOR,
  extractErrorMessage,
  isRuleGranted,
  resolveText,
} from "@checkstack/common";
import { coreServices, type Logger } from "@checkstack/backend-api";
import { maskSecrets, maskSecretsDeep } from "@checkstack/secrets-common";
import type {
  StepTestContext,
  StepTestResult,
} from "@checkstack/automation-common";
import type { DispatchDeps } from "./dispatch/types";
import { renderConfig } from "./dispatch/render";
import { buildInitialScope } from "./dispatch/scope";
import {
  inflateActionConfigSecrets,
  redactActionConfigSecrets,
} from "./action-config-secrets";
import { REDACTED, actionErrorMessage } from "@checkstack/automation-backend-api";
import { checkProducedArtifact } from "./dispatch/artifact-validation";

export interface RunStepTestArgs {
  deps: DispatchDeps;
  logger: Logger;
  automation: { id: string; runAs: string | null };
  action: { action: string; config: Record<string, unknown> };
  context: StepTestContext;
  mode: StepTestResult["mode"];
  confirm: boolean;
}

function failure(
  args: Pick<RunStepTestArgs, "mode">,
  extra: Partial<StepTestResult>,
): StepTestResult {
  return {
    mode: args.mode,
    executed: false,
    supportsDryRun: false,
    needsConfirmation: false,
    success: false,
    ...extra,
  };
}

/**
 * Run ONE provider action against an editable fake context.
 *
 *   - `preview`: render the config exactly as the engine would and return it.
 *     Nothing runs. Secret fields keep their `${{ secrets.X }}` reference.
 *   - `dryRun`: call the action's `dryRun` (only actions that declare one).
 *   - `execute`: really run it, only with `confirm: true`.
 *
 * Mirrors `executeProviderAction` (render, migrate+validate, access check,
 * execute) so a passing test means the same inputs work in a real run.
 */
export async function runStepTest(args: RunStepTestArgs): Promise<StepTestResult> {
  const { deps, action, context, mode } = args;
  const registered = deps.registries.actions.getAction(action.action);
  if (!registered) {
    return failure(args, {
      error: `Unknown action "${action.action}": no plugin registers it.`,
    });
  }
  const supportsDryRun = typeof registered.dryRun === "function";
  const base = { mode, supportsDryRun, needsConfirmation: false };

  let shown: Record<string, unknown> = {};
  const scope = {
    ...buildInitialScope({
      triggerId: "step-test",
      triggerEventId: context.trigger.event,
      payload: context.trigger.payload,
      actor: SYSTEM_ACTOR,
      startedAt: new Date(),
    }),
    artifacts: context.artifacts,
    variables: context.var,
  };

  let rendered: Record<string, unknown>;
  try {
    const renderedRaw = renderConfig({
      config: action.config,
      jsonSchema: registered.configJsonSchema,
      context: scope,
      filters: deps.filters,
    }) as Record<string, unknown>;
    // What the step is TESTED with keeps every `secret()` value; what the
    // result SHOWS never does (an inline value just typed is redacted, a
    // stored marker / `${{ secrets.NAME }}` reference is not a value).
    rendered = renderedRaw;
    shown = await redactActionConfigSecrets({
      schema: registered.config.schema,
      config: renderedRaw,
      replacement: REDACTED,
    });
  } catch (error) {
    return failure(args, {
      ...base,
      error: `Failed to render config: ${extractErrorMessage(error)}`,
    });
  }

  if (mode === "preview") {
    return { ...base, executed: false, success: true, renderedConfig: shown };
  }

  if (mode === "execute" && !args.confirm) {
    return {
      ...base,
      executed: false,
      renderedConfig: shown,
      needsConfirmation: true,
      message:
        "This step has real side effects. Review the inputs above and confirm to run it for real.",
    };
  }
  if (mode === "dryRun" && !registered.dryRun) {
    return failure(args, {
      ...base,
      renderedConfig: shown,
      error: `"${resolveText(registered.label)}" has no dry run. Preview its inputs, or execute it after confirming.`,
    });
  }

  const required = registered.requiredAccessRules ?? [];
  if (required.length > 0) {
    const runAs = args.automation.runAs;
    const granted =
      runAs && deps.resolveRunAsAccessRules
        ? await deps.resolveRunAsAccessRules(runAs)
        : undefined;
    const missing = granted
      ? required.filter((rule) => !isRuleGranted({ granted, rule }))
      : required;
    if (missing.length > 0) {
      return failure(args, {
        ...base,
        renderedConfig: shown,
        error: `The automation's service account is not permitted to run "${registered.qualifiedId}": missing access rule(s) ${missing.join(", ")}.`,
      });
    }
  }

  let parsed: Awaited<ReturnType<typeof registered.config.parseAssumingV1>>;
  try {
    parsed = await registered.config.parseAssumingV1(rendered);
  } catch (error) {
    return failure(args, {
      ...base,
      renderedConfig: shown,
      error: `Config validation failed: ${extractErrorMessage(error)}`,
    });
  }

  // Resolve the step's `secret()` fields exactly like a real run. The values
  // never reach the result: every returned field is masked with them below.
  let secretValues: string[] = [];
  try {
    const inflated = await inflateActionConfigSecrets({
      automationId: args.automation.id,
      schema: registered.config.schema,
      config: parsed as Record<string, unknown>,
      getSecrets: () => deps.getService(coreServices.secrets),
    });
    secretValues = inflated.values;
    parsed = inflated.config as typeof parsed;
  } catch (error) {
    return failure(args, {
      ...base,
      renderedConfig: shown,
      error: `Could not resolve a secret in this step's config: ${extractErrorMessage(error)}`,
    });
  }
  const maskText = (text: string | undefined): string | undefined =>
    text === undefined ? undefined : maskSecrets({ text, values: secretValues });
  const maskDeep = <T>(value: T): T =>
    maskSecretsDeep({ value, values: secretValues }) as T;

  const runAs = args.automation.runAs;
  if (!runAs || !deps.rpcClientForApplication) {
    return failure(args, {
      ...base,
      renderedConfig: shown,
      error: "The automation has no service account to run the step as. Pick one under Run as.",
    });
  }

  try {
    const fn = mode === "dryRun" ? registered.dryRun! : registered.execute;
    const result = await fn({
      config: parsed,
      consumedArtifacts: {},
      scope: {
        trigger: {
          id: "step-test",
          event: context.trigger.event,
          actor: SYSTEM_ACTOR,
          payload: context.trigger.payload,
        },
        artifacts: context.artifacts,
        vars: context.var,
      },
      runId: "step-test",
      automationId: args.automation.id,
      contextKey: null,
      logger: args.logger,
      getService: deps.getService,
      rpcClient: await deps.rpcClientForApplication(runAs),
      runAs,
    });
    // A real run validates the produced artifact against its type and fails
    // the step when the type rejects it. Nothing is recorded here, but the
    // panel shows the same error so a passing test means a passing run.
    if (
      mode === "execute" &&
      result.success &&
      registered.produces &&
      result.artifact !== undefined
    ) {
      const checked = checkProducedArtifact({
        artifactTypes: deps.registries.artifactTypes,
        actionId: registered.qualifiedId,
        artifactType: registered.produces,
        data: result.artifact,
      });
      if (!checked.ok) {
        const artifactError = maskText(checked.error);
        return {
          ...base,
          executed: true,
          renderedConfig: shown,
          success: false,
          artifact: maskDeep(result.artifact),
          artifactError,
          error: artifactError,
        };
      }
    }
    return {
      ...base,
      executed: true,
      renderedConfig: shown,
      success: result.success,
      artifact: maskDeep(result.artifact),
      dryRun: mode === "dryRun" ? maskDeep(result.dryRun) : undefined,
      error: result.success
        ? undefined
        : maskText(
            actionErrorMessage({ error: result.error }) ??
              "The action returned success=false.",
          ),
      message:
        mode === "dryRun"
          ? maskText(result.dryRun?.summary ?? "Dry run: nothing was changed.")
          : undefined,
    };
  } catch (error) {
    return failure(args, {
      ...base,
      executed: true,
      renderedConfig: shown,
      error: maskText(extractErrorMessage(error)),
    });
  }
}
