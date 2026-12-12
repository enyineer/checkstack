import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { SloApi } from "@checkstack/slo-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend";

/**
 * The SLO-owned embed widget: the tightest error budget across an entity's
 * systems, as a number and a gauge (distinct from the list/table widgets).
 * Reads only the derived budget numbers, never the objective's internal config,
 * and renders the budget state as a human label ("Breaching" / "Within budget")
 * with a tone, never a raw boolean or a bare percentage.
 */

const budgetSchema = z.object({
  /** Null when the linked systems define no objective (renders the empty state). */
  remainingPercent: z.number().min(0).max(100).nullable(),
  items: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        tone: z.enum(["neutral", "info", "success", "warning", "danger"]),
      }),
    )
    .max(1),
});

/** No objective: every field empty, so hosts render the widget's empty state, never "100%". */
const noObjective = (): z.infer<typeof budgetSchema> => ({ remainingPercent: null, items: [] });

async function resolveBudget(
  rpcClient: RpcClient,
  systemIds: readonly string[],
): Promise<z.infer<typeof budgetSchema>> {
  if (systemIds.length === 0) {
    return noObjective();
  }
  const { systems } = await rpcClient
    .forPlugin(SloApi)
    .getBulkObjectivesForSystems({ systemIds: [...systemIds] });
  let remaining = 100;
  let breaching = false;
  let hasObjective = false;
  for (const objectives of Object.values(systems)) {
    for (const { status } of objectives) {
      hasObjective = true;
      remaining = Math.min(remaining, status.errorBudgetRemainingPercent);
      if (status.isBreaching) breaching = true;
    }
  }
  if (!hasObjective) {
    return noObjective();
  }
  return {
    remainingPercent: Math.round(remaining * 10) / 10,
    items: [
      breaching
        ? { title: "Breaching", tone: "danger" }
        : { title: "Within budget", tone: "success" },
    ],
  };
}

const sloBudgetWidget = defineEmbedWidget({
  id: "slo.budget",
  surface: "entity-section",
  title: "SLO budget",
  description: "The tightest error budget across the systems this entity links to.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: {
    procedure: "slo.getBulkObjectivesForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "stack",
      children: [
        {
          type: "bigNumber",
          label: "Error budget remaining",
          value: { path: "remainingPercent", format: "percent" },
          thresholds: [
            { op: "lt", value: 20, tone: "danger" },
            { op: "lt", value: 50, tone: "warning" },
          ],
        },
        {
          type: "progress",
          value: { path: "remainingPercent", format: "percent" },
        },
        { type: "list", items: { path: "items" }, maxItems: 1 },
      ],
    },
    empty: { title: "No SLO", text: "No objective is defined for the linked systems." },
  },
  dtoSchema: budgetSchema,
  async resolve({ context }) {
    return resolveBudget(context.rpcClient, context.systemIds);
  },
});

const sloBudgetHome = defineEmbedWidget({
  id: "slo.budgetHome",
  surface: "home",
  title: "SLO budget",
  description: "The tightest error budget across the systems you can read.",
  appliesTo: {},
  dataSource: {
    procedure: "slo.getBulkObjectivesForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "stack",
      children: [
        {
          type: "bigNumber",
          label: "Error budget remaining",
          value: { path: "remainingPercent", format: "percent" },
          thresholds: [
            { op: "lt", value: 20, tone: "danger" },
            { op: "lt", value: 50, tone: "warning" },
          ],
        },
        {
          type: "progress",
          value: { path: "remainingPercent", format: "percent" },
        },
        { type: "list", items: { path: "items" }, maxItems: 1 },
      ],
    },
    empty: { title: "No SLO", text: "No objective is defined for your systems." },
  },
  dtoSchema: budgetSchema,
  async resolve({ context }) {
    return resolveBudget(context.rpcClient, context.systemIds);
  },
});

/** Register the SLO-owned embed widgets. */
export function registerSloEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [sloBudgetWidget, sloBudgetHome]) ext.register(widget);
}
