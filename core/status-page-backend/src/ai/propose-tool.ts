import type { RpcClient } from "@checkstack/backend-api";
import {
  StatusPageApi,
  StatusPageProposeInputSchema,
  statusPageAccess,
  statusPageAiTools,
  statusPageContract,
  type StatusPage,
  type StatusPageProposeInput,
} from "@checkstack/status-page-common";
import type { AiFieldDiff, AiProposalPreview } from "@checkstack/ai-common";
import { ToolValidationError, type RegisteredAiTool } from "@checkstack/ai-backend-api";
import { deriveTeamGate } from "@checkstack/ai-backend";
import type { WidgetTypeRegistry } from "../widget-registry";
import {
  blockName,
  diffDraftLayout,
  diffPageSettings,
  draftLayoutWarnings,
  validateDraftLayout,
  type StatusPageDraftIssue,
} from "./draft-validation";

/** Checks a slug against every page (not only those the caller can read). */
export type SlugTakenCheck = (args: {
  slug: string;
  exceptId?: string;
}) => Promise<boolean>;

export interface StatusPageProposeResult {
  page: StatusPage;
  /** What still has to happen before visitors see the change. */
  next: string;
}

/** Feedback the chat loop and MCP server hand back to the model to fix. */
function draftError(issues: StatusPageDraftIssue[]): ToolValidationError {
  return new ToolValidationError({
    message: `The status page draft is invalid. Fix all of these and propose again:\n${issues
      .map((issue) => `- ${issue.path}: ${issue.message} Fix: ${issue.fix}`)
      .join("\n")}`,
    issues: issues.map((issue) => ({
      path: issue.path.split("."),
      message: `${issue.message} Fix: ${issue.fix}`,
    })),
  });
}

function plural({ count, word }: { count: number; word: string }): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

async function loadPage({
  rpcClient,
  id,
}: {
  rpcClient: RpcClient;
  id: string;
}): Promise<StatusPage> {
  const current = await rpcClient.forPlugin(StatusPageApi).getStatusPage({ id });
  if (!current) {
    throw new Error(
      `Status page ${id} was not found or you cannot view it. Find ids with statuspage_listStatusPages.`,
    );
  }
  return current;
}

/** The fields of a propose input that `updateStatusPage` takes (everything but the routing keys). */
function updateFields(input: StatusPageProposeInput) {
  const { statusPageId: _statusPageId, teamId: _teamId, ...fields } = input;
  return fields;
}

const NEXT_STEP =
  "The change is saved to the draft. Visitors see it only after the page is published with statuspage_publishStatusPage.";

/**
 * Validate a whole draft and describe it for the confirm card. Exported for
 * tests; the tool's `dryRun` is this with the user-scoped client.
 */
export async function previewStatusPageDraft({
  input,
  rpcClient,
  registry,
  isSlugTaken,
}: {
  input: StatusPageProposeInput;
  rpcClient: RpcClient;
  registry: Pick<WidgetTypeRegistry, "get" | "list">;
  isSlugTaken: SlugTakenCheck;
}): Promise<AiProposalPreview<StatusPageProposeInput>> {
  const current = input.statusPageId
    ? await loadPage({ rpcClient, id: input.statusPageId })
    : undefined;

  const issues: StatusPageDraftIssue[] = [];
  if (!current) {
    if (!input.title) {
      issues.push({
        path: "title",
        message: "A new status page needs a title.",
        fix: "Set title, e.g. \"Acme status\".",
      });
    }
    if (!input.slug) {
      issues.push({
        path: "slug",
        message: "A new status page needs a slug (its public address /status/<slug>).",
        fix: "Set slug to lowercase letters, numbers and dashes, e.g. \"acme\".",
      });
    }
  }
  if (input.slug && (await isSlugTaken({ slug: input.slug, exceptId: current?.id }))) {
    issues.push({
      path: "slug",
      message: `The slug "${input.slug}" is already used by another status page.`,
      fix: "Pick a different slug.",
    });
  }
  const layout = input.draftLayout ?? [];
  issues.push(...validateDraftLayout({ layout, registry }));
  if (issues.length > 0) throw draftError(issues);

  const warnings = draftLayoutWarnings({ layout, registry });
  const warningText =
    warnings.length > 0
      ? ` Warnings: ${warnings.map((w) => `${w.path}: ${w.message}`).join(" ")}`
      : "";
  const payload: StatusPageProposeInput = input;

  if (!current) {
    const widgets = layout.length > 0
      ? ` with ${plural({ count: layout.length, word: "block" })} (${layout.map((block) => blockName({ block, registry })).join(", ")})`
      : "";
    return {
      summary: `Create status page "${input.title}" at /status/${input.slug}${widgets}, unpublished.${warningText}`,
      payload,
    };
  }

  const settingsDiff = diffPageSettings({ current, input });
  const layoutChange = input.draftLayout
    ? diffDraftLayout({ before: current.draftLayout, after: input.draftLayout, registry })
    : undefined;
  const parts = [
    ...new Set(settingsDiff.map((row) => `set "${row.label ?? row.path}"`)),
    layoutChange && layoutChange.added.length > 0 &&
      `add ${plural({ count: layoutChange.added.length, word: "block" })}`,
    layoutChange && layoutChange.removed.length > 0 &&
      `remove ${plural({ count: layoutChange.removed.length, word: "block" })}`,
    layoutChange && layoutChange.changed.length > 0 &&
      `change ${plural({ count: layoutChange.changed.length, word: "block" })}`,
    layoutChange?.reordered && "reorder blocks",
  ].filter((part): part is string => typeof part === "string");
  const diff: AiFieldDiff[] = [...settingsDiff, ...(layoutChange?.diff ?? [])];
  return {
    summary: `Update status page "${current.title}": ${parts.join(", ") || "no changes"}.${warningText}`,
    payload,
    diff,
  };
}

/**
 * `statuspage.propose`: create a status page, or edit one, from a whole draft.
 * The dry run validates every block config against the LIVE widget registry
 * (the rule `updateStatusPage` enforces), rejects placeholder ids and a taken
 * slug, and returns every problem at once. Apply runs `createStatusPage` /
 * `updateStatusPage` as the user, so their access rules, instance modes and the
 * "Editor role on every added system" gate apply unchanged.
 */
export function createStatusPageProposeTool({
  registry,
  isSlugTaken,
}: {
  registry: Pick<WidgetTypeRegistry, "get" | "list">;
  isSlugTaken: SlugTakenCheck;
}): RegisteredAiTool<StatusPageProposeInput, StatusPageProposeResult> {
  return {
    id: statusPageAiTools.propose.id,
    label: "Propose a status page",
    description:
      "Create a status page, or edit one (pass statusPageId), from a whole draft: title, slug, visibility, theme, subscription settings, published environments and the draft layout of widget blocks. First call {{tool:statuspage.listWidgetTypes}} for the widget types on this instance, their configSchema, exampleConfig and the resourceFields that need real ids, and look those ids up (never invent ids). For an edit, read the page with {{tool:statuspage.getStatusPage}} and send the complete new draftLayout, keeping the ids of blocks you did not change. The draft is validated (known widget types, every config against its schema, no placeholder ids, a free slug) and an invalid draft is rejected with every problem listed. The page stays unpublished, and layout edits stay in the draft, until {{tool:statuspage.publishStatusPage}}.",
    effect: "mutate",
    input: StatusPageProposeInputSchema,
    requiredAccessRules: [statusPageAccess.page.manage.qualifiedId],
    // Same verdict as the contract procedures it applies through: a team
    // grant on status pages offers the tool; the handlers stay the authority.
    teamGate: deriveTeamGate({ procedure: statusPageContract.updateStatusPage }),
    dryRun: ({ input, rpcClient }) =>
      previewStatusPageDraft({ input, rpcClient, registry, isSlugTaken }),
    async execute({ input, rpcClient }) {
      // Only reached via apply. The contract procedures re-validate the input
      // and authorize the caller exactly like a UI call.
      const client = rpcClient.forPlugin(StatusPageApi);
      const fields = updateFields(input);
      if (input.statusPageId) {
        const page = await client.updateStatusPage({ id: input.statusPageId, ...fields });
        return { page, next: NEXT_STEP };
      }
      const created = await client.createStatusPage({
        title: input.title ?? "Untitled status page",
        slug: input.slug ?? "",
        teamId: input.teamId,
        publishedEnvironmentIds: input.publishedEnvironmentIds ?? undefined,
      });
      const {
        title: _title,
        slug: _slug,
        publishedEnvironmentIds: _envs,
        ...rest
      } = fields;
      const hasMore = Object.values(rest).some((value) => value !== undefined);
      const page = hasMore
        ? await client.updateStatusPage({ id: created.id, ...rest })
        : created;
      return { page, next: NEXT_STEP };
    },
  };
}
