import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { ProblemsApi } from "@checkstack/problems-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend";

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
  id: "problems.openSection",
  surface: "entity-section",
  title: "Open problems",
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
    return resolveOpenProblems(context.rpcClient, context.systemIds);
  },
});

const openProblemsHome = defineEmbedWidget({
  id: "problems.openHome",
  surface: "home",
  title: "Open problems",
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
    return resolveOpenProblems(context.rpcClient, context.systemIds);
  },
});

/** Register the problems-owned embed widgets. */
export function registerProblemsEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [openProblemsSection, openProblemsHome]) ext.register(widget);
}
