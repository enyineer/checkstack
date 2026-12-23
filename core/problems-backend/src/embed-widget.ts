import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { ProblemsApi, pluginMetadata } from "@checkstack/problems-common";
import {
  chunkIds,
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend-api";

/**
 * The problems-owned embed widgets: "Open problems" on an entity section and on
 * the home page. Both read only the summary (title, severity, kind label) -
 * never evidence or a kind's internal config - and the per-kind visibility gate
 * runs in the problems handler.
 */

const problemListSchema = z.object({
  open: z.number().int().min(0),
  problems: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        subtitle: z.string().min(1).max(200).optional(),
        tone: z.enum(["neutral", "info", "success", "warning", "danger"]),
      }),
    )
    .max(50),
});

function toneForSeverity(severity: string): "neutral" | "info" | "warning" | "danger" {
  switch (severity) {
    case "critical":
    case "error": {
      return "danger";
    }
    case "warning": {
      return "warning";
    }
    case "info": {
      return "info";
    }
    default: {
      return "neutral";
    }
  }
}

/** Shared resolver: the active problems over the viewer's linked systems. */
async function resolveOpenProblems(
  rpcClient: RpcClient,
  systemIds: readonly string[],
): Promise<z.infer<typeof problemListSchema>> {
  if (systemIds.length === 0) return { open: 0, problems: [] };
  const { problems, total } = await rpcClient.forPlugin(ProblemsApi).listProblems({
    systemIds: [...systemIds],
    limit: 20,
    offset: 0,
  });
  return {
    open: total,
    problems: problems.map((problem) => ({
      title: problem.title,
      ...(problem.kindLabel ? { subtitle: problem.kindLabel } : {}),
      tone: toneForSeverity(problem.severity),
    })),
  };
}

const openProblemsSection = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "openSection",
  surface: "entity-section",
  label: "Open problems",
  description: "The active problems on the systems this entity links to.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: { procedure: "problems.listProblems", inputMapping: { systemIds: "systemIds" } },
  layout: {
    version: 1,
    root: {
      type: "stack",
      children: [
        {
          type: "bigNumber",
          label: "Open problems",
          value: { path: "open", format: "number" },
          thresholds: [
            { op: "gt", value: 0, tone: "warning" },
            { op: "gte", value: 5, tone: "danger" },
          ],
        },
        { type: "list", items: { path: "problems" }, maxItems: 5 },
      ],
    },
    empty: { title: "No open problems", text: "Nothing is firing on the linked systems." },
  },
  dtoSchema: problemListSchema,
  async resolve({ context }) {
    return resolveOpenProblems(context.userClient, context.systemIds);
  },
});

const openProblemsHome = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "openHome",
  surface: "home",
  label: "Open problems",
  description: "The active problems across the systems you can read.",
  appliesTo: {},
  dataSource: { procedure: "problems.listProblems", inputMapping: { systemIds: "systemIds" } },
  layout: {
    version: 1,
    root: {
      type: "section",
      title: "Open problems",
      children: [
        { type: "stat", label: "Open", value: { path: "open", format: "number" } },
        { type: "list", items: { path: "problems" }, maxItems: 5 },
      ],
    },
    empty: { title: "All clear", text: "No open problems on the systems you can read." },
  },
  dtoSchema: problemListSchema,
  async resolve({ context }) {
    return resolveOpenProblems(context.userClient, context.systemIds);
  },
});

/** `listProblems` takes at most this many `systemIds` per call. */
export const PROBLEMS_SYSTEM_ID_CHUNK = 500;
/** The most problems the overview lists. */
export const PROBLEMS_OVERVIEW_CAP = 50;

const SEVERITY_WORD: Readonly<Record<string, string>> = {
  critical: "Critical",
  error: "Error",
  warning: "Warning",
  info: "Info",
};

/** The most system names a problem lists (a problem belongs to one system today). */
const PROBLEM_SYSTEMS_SHOWN = 5;

const overviewSchema = z.object({
  open: z.number().int().min(0),
  problems: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        subtitle: z.string().min(1).max(200).optional(),
        badge: z.string().min(1).max(32),
        tone: z.enum(["neutral", "info", "success", "warning", "danger"]),
        /** Names of the (readable) systems; empty for an instance-level problem. */
        systems: z.array(z.string().min(1).max(200)).max(PROBLEM_SYSTEMS_SHOWN),
        at: z.string().min(1).max(64).optional(),
        href: z.string().min(1).max(512).optional(),
      }),
    )
    .max(PROBLEMS_OVERVIEW_CAP),
});

/**
 * The open problems over `systemIds` (the viewer's readable, filtered systems).
 * Set-based: one `listProblems` per chunk of 500 ids, merged newest first. A
 * problem belongs to one system, so the chunks partition the problems and the
 * per-chunk totals add up. Instance-level problems (tied to no system) are one
 * more call, made only for the whole-instance view.
 */
export async function resolveProblemsOverview({
  rpcClient,
  systemIds,
  systemNames = new Map(),
  environmentId,
  includeInstanceLevel = false,
}: {
  /** The VIEWER's client: the problems plugin's per-kind read gate applies. */
  rpcClient: RpcClient;
  systemIds: readonly string[];
  /** Names of the readable systems (from the platform), never of an unreadable one. */
  systemNames?: ReadonlyMap<string, string>;
  /** Only problems of this environment (plus problems tied to none). */
  environmentId?: string;
  /**
   * Also list the instance-level problems that belong to no system (a
   * disconnected satellite, a platform problem), when the caller passes their
   * kind's read gate. Only for the whole-instance view.
   */
  includeInstanceLevel?: boolean;
}): Promise<z.infer<typeof overviewSchema>> {
  if (systemIds.length === 0 && !includeInstanceLevel) return { open: 0, problems: [] };
  const allowed = new Set(systemIds);
  const client = rpcClient.forPlugin(ProblemsApi);
  let open = 0;
  const rows: Array<{ at: Date; value: z.infer<typeof overviewSchema>["problems"][number] }> = [];
  const take = (problem: Awaited<ReturnType<typeof client.listProblems>>["problems"][number]) => {
    const name =
      problem.systemId !== null && allowed.has(problem.systemId)
        ? systemNames.get(problem.systemId)
        : undefined;
    rows.push({
      at: new Date(problem.openedAt),
      value: {
        title: problem.title,
        ...(problem.kindLabel ? { subtitle: problem.kindLabel } : {}),
        badge: SEVERITY_WORD[problem.severity] ?? "Info",
        tone: toneForSeverity(problem.severity),
        systems: name ? [name] : [],
        at: new Date(problem.openedAt).toISOString(),
        ...(problem.href ? { href: problem.href } : {}),
      },
    });
  };
  if (systemIds.length > 0) {
    for (const chunk of chunkIds({ ids: systemIds, size: PROBLEMS_SYSTEM_ID_CHUNK })) {
      const { problems, total } = await client.listProblems({
        systemIds: chunk,
        ...(environmentId === undefined ? {} : { environmentId }),
        limit: PROBLEMS_OVERVIEW_CAP,
        offset: 0,
      });
      open += total;
      for (const problem of problems) take(problem);
    }
  }
  if (includeInstanceLevel) {
    const { problems, total } = await client.listProblems({
      withoutSystem: true,
      limit: PROBLEMS_OVERVIEW_CAP,
      offset: 0,
    });
    open += total;
    for (const problem of problems) take(problem);
  }
  rows.sort((a, b) => b.at.getTime() - a.at.getTime());
  return { open, problems: rows.slice(0, PROBLEMS_OVERVIEW_CAP).map((row) => row.value) };
}

const openProblemsOverview = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "openOverview",
  surface: "home",
  scope: "instance",
  label: "Open problems",
  description: "The open problems across every system you can read.",
  appliesTo: {},
  dataSource: { procedure: "problems.listProblems", inputMapping: { systemIds: "systemIds" } },
  layout: {
    version: 1,
    root: {
      type: "section",
      title: "Open problems",
      children: [
        { type: "stat", label: "Open", value: { path: "open", format: "number" } },
        { type: "list", items: { path: "problems" }, maxItems: 10 },
      ],
    },
    empty: { title: "All clear", text: "No open problems on the systems you can read." },
  },
  dtoSchema: overviewSchema,
  async resolve({ context }) {
    return resolveProblemsOverview({
      rpcClient: context.userClient,
      systemIds: context.systemIds,
      systemNames: context.systemNames,
      ...(context.environmentId === undefined ? {} : { environmentId: context.environmentId }),
      // Instance-level problems belong to no system and no environment: they are
      // part of the whole-instance view only, never of a group, "mine" or
      // environment slice.
      includeInstanceLevel: context.filter === undefined && context.environmentId === undefined,
    });
  },
  isTruncated: (data) => data.open > data.problems.length,
});

/** Register the problems-owned embed widgets. */
export function registerProblemsEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [openProblemsSection, openProblemsHome, openProblemsOverview]) {
    ext.register(widget);
  }
}
