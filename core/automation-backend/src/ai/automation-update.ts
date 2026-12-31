import type { RpcClient, AuthUser } from "@checkstack/backend-api";
import { toRecord } from "@checkstack/common";
import {
  AutomationApi,
  UpdateAutomationInputSchema,
  automationAccess,
  type Automation,
  type UpdateAutomationInput,
  automationAiTools,
} from "@checkstack/automation-common";
import {
  computeFieldDiff,
  type AiProposalPreview,
  type AiFieldDiff,
} from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { describeOutcomes, triggerTargetDiff } from "./outcome-summary";

/** Output returned once a human applies the update (the updated automation). */
export interface AutomationUpdateApplyResult {
  automation: Automation;
}

/** Flatten validateDefinition issues into a model-actionable message. */
function formatIssues(
  issues: Array<{ path: Array<string | number>; message: string }>,
): string {
  return issues
    .map((issue) =>
      issue.path.length > 0
        ? `${issue.path.join(".")}: ${issue.message}`
        : issue.message,
    )
    .join("; ");
}

/**
 * `automation.update` - update an existing automation by id with a partial body.
 *
 * `effect: "mutate"` - non-destructive, so it auto-applies in AUTO mode and is
 * confirm-gated in APPROVE mode, like `automation.propose`. When the body
 * includes a new `definition`, `dryRun` runs the automation plugin's
 * `validateDefinition` (the same dry-run as create) so an invalid edit is
 * rejected with structured detail before apply.
 */
export function createAutomationUpdateTool(): RegisteredAiTool<
  UpdateAutomationInput,
  AutomationUpdateApplyResult
> {
  const dryRun = async ({
    input,
    rpcClient,
  }: {
    input: UpdateAutomationInput;
    principal: AuthUser;
    rpcClient: RpcClient;
  }): Promise<AiProposalPreview<UpdateAutomationInput>> => {
    const automationClient = rpcClient.forPlugin(AutomationApi);
    const existing = await automationClient.getAutomation({ id: input.id });
    let warnings: Array<{ path: Array<string | number>; message: string }> = [];
    if (input.definition) {
      const validation = await automationClient.validateDefinition({
        definition: input.definition,
        baseline: existing.definition,
      });
      if (!validation.valid) {
        throw new Error(
          `The updated automation definition is invalid: ${formatIssues(validation.errors)}`,
        );
      }
      warnings = validation.warnings ?? [];
    }
    const name = input.name ?? existing.name;
    // before -> after diff over only the fields this update actually sets (id is
    // the selector, not a change).
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const existingRecord = toRecord(existing);
    const inputRecord = toRecord(input);
    const diff: AiFieldDiff[] = [];
    for (const key of Object.keys(inputRecord)) {
      if (key === "id") continue;
      before[key] = existingRecord[key];
      after[key] = inputRecord[key];
    }
    diff.push(...computeFieldDiff({ before, after }));
    // Target / behavior per trigger, so a one-group change is visible.
    if (input.definition) {
      diff.push(
        ...triggerTargetDiff({ before: existing.definition, after: input.definition }),
      );
    }
    const sentences = input.definition
      ? await describeOutcomes({ definition: input.definition, rpcClient })
      : [];
    return {
      summary: [
        `Update automation "${name}".`,
        ...sentences,
        ...(warnings.length > 0 ? [`Warnings: ${formatIssues(warnings)}`] : []),
      ].join(" "),
      payload: input,
      diff,
    };
  };

  return {
    id: automationAiTools.update.id,
    label: "Update an automation",
    description:
      "Update an existing automation by id with a partial body (name, description, group, status, or a new definition). When a definition is provided it is validated like create. Find the id with the automation read tools first.",
    effect: "mutate",
    names: {
      id: { noun: "automation", read: { procedure: "getAutomation", args: { id: "$id" } } },
    },
    input: UpdateAutomationInputSchema,
    requiredAccessRules: [
      automationAccess.manage.qualifiedId,
    ],
    dryRun,
    async execute({ input, rpcClient }) {
      const automationClient = rpcClient.forPlugin(AutomationApi);
      const automation = await automationClient.updateAutomation(input);
      return { automation };
    },
  };
}
