import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { SloApi } from "@checkstack/slo-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend";

/**
 * The SLO-owned embed widget: the tightest error budget across an entity's
 * systems, as a progress gauge (distinct from the list/table widgets). Reads
 * only the derived budget numbers, never the objective's internal config.
 */

const budgetSchema = z.object({
  remainingPercent: z.number().min(0).max(100),
  breaching: z.boolean(),
});

async function resolveBudget(
  rpcClient: RpcClient,
  systemIds: readonly string[],
): Promise<z.infer<typeof budgetSchema>> {
  if (systemIds.length === 0) return { remainingPercent: 100, breaching: false };
  const { systems } = await rpcClient
    .forPlugin(SloApi)
    .getBulkObjectivesForSystems({ systemIds: [...systemIds] });
  let remaining = 100;
  let breaching = false;
  for (const objectives of Object.values(systems)) {
    for (const { status } of objectives) {
      remaining = Math.min(remaining, status.errorBudgetRemainingPercent);
      if (status.isBreaching) breaching = true;
    }
  }
  return { remainingPercent: Math.round(remaining * 10) / 10, breaching };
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
          type: "progress",
          label: "Error budget remaining",
          value: { path: "remainingPercent", format: "percent" },
          max: { path: "remainingPercent" },
          thresholds: [
            { op: "lt", value: 20, tone: "danger" },
            { op: "lt", value: 50, tone: "warning" },
          ],
        },
        {
          type: "keyValue",
          items: [
            {
              key: "Remaining",
              value: { path: "remainingPercent", format: "percent" },
            },
            { key: "Breaching", value: { path: "breaching" } },
          ],
        },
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
      type: "grid",
      columns: 1,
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
        { type: "progress", value: { path: "remainingPercent", format: "percent" }, max: { path: "remainingPercent" } },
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
