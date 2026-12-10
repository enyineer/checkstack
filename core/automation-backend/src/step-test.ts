import {
  SYSTEM_ACTOR,
  extractErrorMessage,
  isRuleGranted,
  resolveText,
} from "@checkstack/common";
import type { Logger } from "@checkstack/backend-api";
import type {
  StepTestContext,
  StepTestResult,
} from "@checkstack/automation-common";
import type { DispatchDeps } from "./dispatch/types";
import { renderConfig } from "./dispatch/render";
import { buildInitialScope } from "./dispatch/scope";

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
    rendered = renderConfig({
      config: action.config,
      jsonSchema: registered.configJsonSchema,
      context: scope,
      filters: deps.filters,
    }) as Record<string, unknown>;
  } catch (error) {
    return failure(args, {
      ...base,
      error: `Failed to render config: ${extractErrorMessage(error)}`,
    });
  }

  if (mode === "preview") {
    return { ...base, executed: false, success: true, renderedConfig: rendered };
  }

  if (mode === "execute" && !args.confirm) {
    return {
      ...base,
      executed: false,
      renderedConfig: rendered,
      needsConfirmation: true,
      message:
        "This step has real side effects. Review the inputs above and confirm to run it for real.",
    };
  }
  if (mode === "dryRun" && !registered.dryRun) {
    return failure(args, {
      ...base,
      renderedConfig: rendered,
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
        renderedConfig: rendered,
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
      renderedConfig: rendered,
      error: `Config validation failed: ${extractErrorMessage(error)}`,
    });
  }

  const runAs = args.automation.runAs;
  if (!runAs || !deps.rpcClientForApplication) {
    return failure(args, {
      ...base,
      renderedConfig: rendered,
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
    return {
      ...base,
      executed: true,
      renderedConfig: rendered,
      success: result.success,
      artifact: result.artifact,
      dryRun: mode === "dryRun" ? result.dryRun : undefined,
      error: result.success ? undefined : (result.error ?? "The action returned success=false."),
      message:
        mode === "dryRun"
          ? (result.dryRun?.summary ?? "Dry run: nothing was changed.")
          : undefined,
    };
  } catch (error) {
    return failure(args, {
      ...base,
      executed: true,
      renderedConfig: rendered,
      error: extractErrorMessage(error),
    });
  }
}
