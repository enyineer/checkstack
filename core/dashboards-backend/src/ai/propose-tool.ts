import { z } from "zod";
import type { RpcClient } from "@checkstack/backend-api";
import {
  CreateDashboardInputSchema,
  DashboardsApi,
  UpdateDashboardInputSchema,
  dashboardsAccess,
  type Dashboard,
  type Panel,
  describePublicAccessGap,
  dashboardsAiTools,
} from "@checkstack/dashboards-common";
import { diffConfig, type AiFieldDiff, type AiProposalPreview } from "@checkstack/ai-common";
import { ToolValidationError, type RegisteredAiTool } from "@checkstack/ai-backend-api";
import type { BuildingBlocksRegistry } from "../building-blocks";
import {
  renderLayoutPreview,
  validateDashboardDraft,
  type DraftIssue,
} from "./draft-validation";
import {
  VISUAL_INSPECTION_STEPS,
  appBaseUrl,
  dashboardViewLinks,
  type DashboardViewLinks,
} from "./view-links";

/**
 * Input of `dashboards.propose`: a whole dashboard draft. With `dashboardId`
 * it edits that dashboard (fields left out keep their value; `panels` replaces
 * the whole panel list); without it, it creates one.
 */
export const DashboardsProposeInputSchema = UpdateDashboardInputSchema.omit({
  id: true,
}).extend({
  dashboardId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Edit this dashboard (read the current dashboard first and send the full new panel list). Omit to create a new dashboard.",
    ),
  systemId: CreateDashboardInputSchema.shape.systemId,
  teamId: z
    .string()
    .optional()
    .describe("Owning team of a NEW dashboard; required when you hold no global dashboard manage rule."),
});
export type DashboardsProposeInput = z.infer<typeof DashboardsProposeInputSchema>;

export interface DashboardsProposeResult {
  dashboard: Dashboard;
  /** Where to open it in a browser tool to check it visually. */
  links: DashboardViewLinks;
  layoutPreview: string;
  visualInspection: string;
}

/** Feedback the chat loop and MCP server hand back to the model to fix. */
function draftError(issues: DraftIssue[]): ToolValidationError {
  return new ToolValidationError({
    message: `The dashboard draft is invalid. Fix these and propose again:\n${issues
      .map((issue) => `- ${issue.path}: ${issue.message}`)
      .join("\n")}`,
    issues: issues.map((issue) => ({ path: [issue.path], message: issue.message })),
  });
}

function plural({ count, word }: { count: number; word: string }): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** A per-panel diff summary of an update. */
export function diffPanels({
  before,
  after,
}: {
  before: Panel[];
  after: Panel[];
}): { added: string[]; removed: string[]; changed: string[] } {
  const old = new Map(before.map((p) => [p.id, JSON.stringify(p)]));
  const next = new Set(after.map((p) => p.id));
  return {
    added: after.filter((p) => !old.has(p.id)).map((p) => p.id),
    removed: before.filter((p) => !next.has(p.id)).map((p) => p.id),
    changed: after
      .filter((p) => old.has(p.id) && old.get(p.id) !== JSON.stringify(p))
      .map((p) => p.id),
  };
}

const FIELD_LABELS = {
  title: "Title",
  description: "Description",
  tags: "Tags",
  settings: "Dashboard settings",
  visibility: "Who can see it",
  visibleRoleIds: "Roles that can see it",
} as const;

const DIFF_FIELDS = Object.keys(FIELD_LABELS) as Array<keyof typeof FIELD_LABELS>;

/** What a person calls a panel: its title, else where it is. */
function panelName({ panel }: { panel: Panel }): string {
  return panel.title ? `Panel ${panel.title}` : "Panel without a title";
}

function panelPlace({ panel }: { panel: Panel }): string {
  const { x, y, w, h } = panel.gridPos;
  return `column ${x + 1}, row ${y + 1}, ${w} wide, ${h} high`;
}

/** Before -> after of the panels, panel by panel, without their ids. */
export function describePanelChanges({
  before,
  after,
}: {
  before: Panel[];
  after: Panel[];
}): AiFieldDiff[] {
  const old = new Map(before.map((panel) => [panel.id, panel]));
  const next = new Set(after.map((panel) => panel.id));
  return [
    ...after.flatMap((panel): AiFieldDiff[] => {
      const label = panelName({ panel });
      const path = `panels.${panel.id}`;
      const was = old.get(panel.id);
      if (!was) return [{ path, label, before: undefined, after: "Added" }];
      const { gridPos: _was, id: _wasId, ...settingsBefore } = was;
      const { gridPos: _now, id: _nowId, ...settingsAfter } = panel;
      const places = [panelPlace({ panel: was }), panelPlace({ panel })];
      return [
        ...diffConfig({
          before: settingsBefore,
          after: settingsAfter,
          schema: undefined,
          path,
          label,
        }),
        ...(places[0] === places[1]
          ? []
          : [
              {
                path: `${path}.gridPos`,
                label: `${label} > Place`,
                before: places[0],
                after: places[1],
              },
            ]),
      ];
    }),
    ...before
      .filter((panel) => !next.has(panel.id))
      .map((panel) => ({
        path: `panels.${panel.id}`,
        label: panelName({ panel }),
        before: "On the dashboard",
        after: undefined,
      })),
  ];
}

/** Before -> after of the top-level fields an update touches. */
export function diffDashboardFields({
  current,
  input,
}: {
  current: Dashboard;
  input: DashboardsProposeInput;
}): AiFieldDiff[] {
  const diff: AiFieldDiff[] = [];
  for (const field of DIFF_FIELDS) {
    const after = input[field];
    if (after === undefined) continue;
    const before = current[field];
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      diff.push({ path: field, label: FIELD_LABELS[field], before, after });
    }
  }
  return diff;
}

async function loadDashboard({
  rpcClient,
  id,
}: {
  rpcClient: RpcClient;
  id: string;
}): Promise<Dashboard> {
  const current = await rpcClient.forPlugin(DashboardsApi).getDashboard({ id });
  if (!current) {
    throw new Error(
      `Dashboard ${id} was not found or you cannot view it. Find ids with dashboards_listDashboards.`,
    );
  }
  return current;
}

/** The apply result: the dashboard plus where and how to look at it. */
function appliedResult({
  dashboard,
  baseUrl,
}: {
  dashboard: Dashboard;
  baseUrl: string;
}): DashboardsProposeResult {
  return {
    dashboard,
    links: dashboardViewLinks({ baseUrl, dashboard }),
    layoutPreview: renderLayoutPreview({ panels: dashboard.panels }),
    visualInspection: VISUAL_INSPECTION_STEPS,
  };
}

/**
 * Warnings for a public draft: the data sources whose panels would be empty for
 * a guest, with the capability the Anonymous role lacks. A failed check is
 * skipped (it is advice, not validation).
 */
export async function publicAccessWarnings({
  rpcClient,
  panels,
}: {
  rpcClient: RpcClient;
  panels: Panel[];
}): Promise<DraftIssue[]> {
  const dataSourceIds = [
    ...new Set(panels.flatMap((p) => (p.queries ?? []).map((q) => q.dataSourceId))),
  ];
  try {
    const { gaps } = await rpcClient
      .forPlugin(DashboardsApi)
      .getPublicAccessGaps({ dataSourceIds });
    return gaps.map((gap) => ({
      path: "visibility",
      message: describePublicAccessGap({ gap }),
    }));
  } catch {
    return [];
  }
}

/**
 * `dashboards.propose` - create or edit a dashboard from a drafted panel list.
 * The dry run validates every panel against the registered data sources,
 * visualizations and widgets and the grid, and renders a text picture of the
 * layout for review. Apply runs `createDashboard` / `updateDashboard` as the
 * user, so the contract's team/system authorization applies unchanged.
 */
export function createDashboardsProposeTool({
  registry,
  baseUrl = appBaseUrl,
}: {
  registry: BuildingBlocksRegistry;
  /** The app's public origin, read at call time. */
  baseUrl?: () => string;
}): RegisteredAiTool<DashboardsProposeInput, DashboardsProposeResult> {
  return {
    id: dashboardsAiTools.propose.id,
    label: "Propose a dashboard",
    description:
      "Create a dashboard, or edit one (pass dashboardId), from a drafted list of panels. First call {{tool:dashboards.getBuildingBlocks}} for the panel types, data sources and their query fields, and use the discovery tools it names to find real ids (never invent ids). For an edit, read the dashboard with {{tool:dashboards.getDashboard}} and send the complete new panel list. The draft is validated (known panel types and data sources, valid queries and options, panels inside the 24-column grid without overlaps) and an invalid draft is rejected with every problem listed. A system dashboard sets systemId (from {{tool:catalog.listSystems}}); a global dashboard omits it and sets systemId on each query instead. Once applied, the result has the URL to open it in a browser tool and check it visually ({{tool:dashboards.inspect}} gives the same for any dashboard).",
    effect: "mutate",
    names: { "panels.queries.refId": { readable: true } },
    input: DashboardsProposeInputSchema,
    requiredAccessRules: [
      dashboardsAccess.dashboard.manage.qualifiedId,
    ],
    async dryRun({
      input,
      rpcClient,
    }): Promise<AiProposalPreview<DashboardsProposeInput>> {
      const current = input.dashboardId
        ? await loadDashboard({ rpcClient, id: input.dashboardId })
        : undefined;
      if (!current && !input.title) {
        throw draftError([
          { path: "title", message: "A new dashboard needs a title." },
        ]);
      }
      if (current && input.systemId !== undefined && input.systemId !== current.systemId) {
        throw draftError([
          { path: "systemId", message: "A dashboard's system cannot be changed; create a new dashboard instead." },
        ]);
      }
      const panels = input.panels ?? current?.panels ?? [];
      const dashboardSystemId = current ? current.systemId : (input.systemId ?? null);
      const { errors, warnings } = validateDashboardDraft({
        panels,
        dashboardSystemId,
        registry,
      });
      if (errors.length > 0) throw draftError(errors);

      // A public dashboard is queried as the visitor: warn (never block) about
      // data sources the Anonymous role cannot use, naming the capability.
      const visibility = input.visibility ?? current?.visibility;
      if (visibility === "public") {
        warnings.push(
          ...(await publicAccessWarnings({ rpcClient, panels })),
        );
      }

      const layoutPreview = renderLayoutPreview({ panels });
      const warningText =
        warnings.length > 0
          ? ` Warnings: ${warnings.map((w) => `${w.path}: ${w.message}`).join(" ")}`
          : "";
      const payload = {
        ...input,
        layoutPreview,
        warnings: warnings.map((w) => `${w.path}: ${w.message}`),
      };

      if (!current) {
        const scope = input.systemId ? "for its system" : "as a global dashboard";
        return {
          summary: `Create dashboard "${input.title}" ${scope} with ${plural({ count: panels.length, word: "panel" })}.${warningText}`,
          payload,
        };
      }

      const changes = input.panels
        ? diffPanels({ before: current.panels, after: input.panels })
        : { added: [], removed: [], changed: [] };
      const parts = [
        changes.added.length > 0 && `add ${plural({ count: changes.added.length, word: "panel" })}`,
        changes.removed.length > 0 && `remove ${plural({ count: changes.removed.length, word: "panel" })}`,
        changes.changed.length > 0 && `change ${plural({ count: changes.changed.length, word: "panel" })}`,
      ].filter(Boolean);
      const fieldDiff = diffDashboardFields({ current, input });
      const diff: AiFieldDiff[] = [
        ...fieldDiff,
        ...(input.panels
          ? describePanelChanges({ before: current.panels, after: input.panels })
          : []),
      ];
      const what = [
        ...parts,
        ...fieldDiff.map((d) => `set "${d.label}"`),
      ].join(", ");
      return {
        summary: `Update dashboard "${current.title}": ${what || "no changes"}.${warningText}`,
        payload,
        diff,
      };
    },
    async execute({ input, rpcClient }) {
      // Only reached via apply. The contract procedures re-validate the input
      // and authorize the caller (system manage / team grants) as usual.
      const client = rpcClient.forPlugin(DashboardsApi);
      const { dashboardId, systemId, teamId, ...fields } = input;
      const url = baseUrl();
      if (dashboardId) {
        return appliedResult({
          dashboard: await client.updateDashboard({ id: dashboardId, ...fields }),
          baseUrl: url,
        });
      }
      const dashboard = await client.createDashboard({
        ...fields,
        title: fields.title ?? "Untitled dashboard",
        description: fields.description ?? undefined,
        systemId,
        teamId,
      });
      return appliedResult({ dashboard, baseUrl: url });
    },
  };
}
