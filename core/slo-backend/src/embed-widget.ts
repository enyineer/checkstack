import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import {
  SLO_AT_RISK_BUDGET_PERCENT,
  SLO_TIER_WORD,
  SloApi,
  classifySloStatus,
  describeSloPace,
  describeSloTarget,
  pluginMetadata,
  sloRoutes,
  sloTooFastText,
  type SloStatusTier,
} from "@checkstack/slo-common";
import {
  chunkIds,
  defineEmbedWidget,
  type WidgetExtensionPoint,
  clipLabel,
} from "@checkstack/embed-backend-api";

/**
 * The SLO-owned embed widget: the least downtime left across an entity's
 * systems, as a number and a gauge (distinct from the list/table widgets).
 * Reads only the derived numbers, never the objective's internal config, and
 * says the state in the words and tiers of every other SLO surface.
 */

/** The tone of a tier inside an SLO widget. */
const TIER_TONE: Readonly<Record<SloStatusTier, "success" | "warning" | "danger">> = {
  healthy: "success",
  "at-risk": "warning",
  degraded: "warning",
  breaching: "danger",
};

/** The tiers, worst first. */
const TIERS_WORST_FIRST: readonly SloStatusTier[] = [
  "breaching",
  "degraded",
  "at-risk",
  "healthy",
];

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
  const tiers = new Set<SloStatusTier>();
  for (const objectives of Object.values(systems)) {
    for (const { status } of objectives) {
      remaining = Math.min(remaining, status.errorBudgetRemainingPercent);
      tiers.add(classifySloStatus(status));
    }
  }
  const worst = TIERS_WORST_FIRST.find((tier) => tiers.has(tier));
  if (!worst) {
    return noObjective();
  }
  return {
    remainingPercent: Math.round(remaining * 10) / 10,
    items: [{ title: SLO_TIER_WORD[worst], tone: TIER_TONE[worst] }],
  };
}

const sloBudgetWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "budget",
  surface: "entity-section",
  label: "SLO downtime left",
  description: "The least downtime left across the linked systems.",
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
          label: "Downtime left",
          value: { path: "remainingPercent", format: "percent" },
          thresholds: [
            { op: "lt", value: SLO_AT_RISK_BUDGET_PERCENT, tone: "danger" },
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
    empty: { title: "No SLO", text: "The linked systems have no SLO." },
  },
  dtoSchema: budgetSchema,
  async resolve({ context }) {
    return resolveBudget(context.userClient, context.systemIds);
  },
});

const sloBudgetHome = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "budgetHome",
  surface: "home",
  label: "SLO downtime left",
  description: "The least downtime left across the systems you can see.",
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
          label: "Downtime left",
          value: { path: "remainingPercent", format: "percent" },
          thresholds: [
            { op: "lt", value: SLO_AT_RISK_BUDGET_PERCENT, tone: "danger" },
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
    empty: { title: "No SLO", text: "Your systems have no SLO." },
  },
  dtoSchema: budgetSchema,
  async resolve({ context }) {
    return resolveBudget(context.userClient, context.systemIds);
  },
});

/** `getBulkObjectivesForSystems` takes at most this many `systemIds` per call. */
export const SLO_SYSTEM_ID_CHUNK = 1000;
/** The most objectives the overview lists. */
export const SLO_OVERVIEW_CAP = 50;

const overviewSchema = z.object({
  total: z.number().int().min(0),
  breaching: z.number().int().min(0),
  objectives: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        system: z.string().min(1).max(200).optional(),
        remainingPercent: z.number().min(0).max(100),
        badge: z.string().min(1).max(40),
        tone: z.enum(["neutral", "info", "success", "warning", "danger"]),
        href: z.string().min(1).max(512),
      }),
    )
    .max(SLO_OVERVIEW_CAP),
});

/**
 * The objectives of `systemIds` with their downtime left, least first. One
 * bulk read per chunk of 1000 ids plus one catalog read for system names.
 */
export async function resolveBudgetOverview({
  rpcClient,
  systemIds,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
}): Promise<z.infer<typeof overviewSchema>> {
  if (systemIds.length === 0) return { total: 0, breaching: 0, objectives: [] };
  const allowed = new Set(systemIds);
  const client = rpcClient.forPlugin(SloApi);
  const all: Array<{
    objective: { id: string; systemId: string; target: number; windowDays: number };
    status: {
      isBreaching: boolean;
      hasOpenDowntime: boolean;
      errorBudgetRemainingPercent: number;
      healthCheckConfigurationId: string | null;
      healthCheckConfigurationName: string | null;
    };
  }> = [];
  for (const chunk of chunkIds({ ids: systemIds, size: SLO_SYSTEM_ID_CHUNK })) {
    const { systems } = await client.getBulkObjectivesForSystems({ systemIds: chunk });
    for (const entries of Object.values(systems)) {
      for (const entry of entries) {
        if (allowed.has(entry.objective.systemId)) all.push(entry);
      }
    }
  }
  if (all.length === 0) return { total: 0, breaching: 0, objectives: [] };
  const { systems } = await rpcClient.forPlugin(CatalogApi).listSystems();
  const names = new Map(
    systems.filter((system) => allowed.has(system.id)).map((system) => [system.id, system.name]),
  );
  const rows = all
    .map(({ objective, status }) => {
      const remaining = Math.min(100, Math.max(0, Math.round(status.errorBudgetRemainingPercent * 10) / 10));
      const tier = classifySloStatus(status);
      const system = names.get(objective.systemId);
      return {
        rank: status.errorBudgetRemainingPercent,
        value: {
          title: clipLabel({ text: describeSloTarget({
            ...objective,
            healthCheckConfigurationId: status.healthCheckConfigurationId,
            healthCheckConfigurationName: status.healthCheckConfigurationName,
          }) }),
          ...(system ? { system } : {}),
          remainingPercent: remaining,
          badge: SLO_TIER_WORD[tier],
          tone: TIER_TONE[tier],
          href: resolveRoute(sloRoutes.routes.detail, { sloId: objective.id }),
        },
      };
    })
    .toSorted((a, b) => a.rank - b.rank);
  return {
    total: rows.length,
    breaching: all.filter(({ status }) => status.isBreaching).length,
    objectives: rows.slice(0, SLO_OVERVIEW_CAP).map((row) => row.value),
  };
}

const sloBudgetOverview = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "budgetOverview",
  surface: "home",
  scope: "instance",
  label: "SLOs",
  description: "Every SLO of the systems you can see and how much downtime it still allows, least first.",
  appliesTo: {},
  dataSource: {
    procedure: "slo.getBulkObjectivesForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "section",
      title: "SLOs",
      children: [
        { type: "stat", label: SLO_TIER_WORD.breaching, value: { path: "breaching", format: "number" } },
        { type: "list", items: { path: "objectives" }, maxItems: 10 },
      ],
    },
    empty: { title: "No SLOs", text: "The systems you can see have no SLO." },
  },
  dtoSchema: overviewSchema,
  async resolve({ context }) {
    return resolveBudgetOverview({ rpcClient: context.userClient, systemIds: context.systemIds });
  },
  isTruncated: (data) => data.total > data.objectives.length,
});

// ---------------------------------------------------------------------------
// slo.burn: the budget BURN of an entity's objectives (entity section)
// ---------------------------------------------------------------------------

/** The most objectives the burn section lists. */
export const SLO_BURN_CAP = 10;
/** Days of daily snapshots the trend looks at. */
export const SLO_BURN_TREND_DAYS = 7;

const burnSchema = z.object({
  objectives: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        remainingPercent: z.number().min(0).max(100),
        burnRate: z.number().min(0).nullable(),
        trend: z.enum(["Improving", "Steady", "Worsening"]).nullable(),
        label: z.string().min(1).max(120),
        tone: z.enum(["neutral", "info", "success", "warning", "danger"]),
      }),
    )
    .max(SLO_BURN_CAP),
});

/** Tone of a burn: a missed SLO wins, else the SLO's own "used too fast at" decides. */
export function burnTone({
  burnRate,
  isBreaching,
  fastBurnMultiplier,
}: {
  burnRate: number | null;
  isBreaching: boolean;
  fastBurnMultiplier: number;
}): "success" | "warning" | "danger" | "neutral" {
  if (isBreaching) return "danger";
  if (burnRate === null) return "neutral";
  if (burnRate >= fastBurnMultiplier) return "danger";
  if (sloTooFastText({ burnRate })) return "warning";
  return "success";
}

/**
 * The trend of an objective's burn from its daily snapshots (oldest first):
 * the latest burn rate against the earliest one in the window. More than 10%
 * (and 0.1 absolute) higher is Worsening, lower by the same margin Improving,
 * else Steady. Fewer than two snapshots with a burn rate give `null`.
 */
export function burnTrend({
  burnRates,
}: {
  burnRates: ReadonlyArray<number | null>;
}): "Improving" | "Steady" | "Worsening" | null {
  const known = burnRates.filter((rate): rate is number => rate !== null);
  if (known.length < 2) return null;
  const first = known[0] as number;
  const last = known.at(-1) as number;
  const margin = Math.max(0.1, first * 0.1);
  if (last > first + margin) return "Worsening";
  if (last < first - margin) return "Improving";
  return "Steady";
}

/**
 * The burn of the objectives on `systemIds`, tightest budget first, at most 10.
 * Everything is read AS the viewer (their own bulk read and snapshot reads);
 * the trend is one snapshot read per listed objective (at most 10).
 */
export async function resolveBudgetBurn({
  client,
  systemIds,
  now = new Date(),
}: {
  client: RpcClient;
  systemIds: readonly string[];
  now?: Date;
}): Promise<z.infer<typeof burnSchema>> {
  if (systemIds.length === 0) return { objectives: [] };
  const slo = client.forPlugin(SloApi);
  const { systems } = await slo.getBulkObjectivesForSystems({ systemIds: [...systemIds] });
  const entries = Object.values(systems)
    .flat()
    .toSorted((a, b) => a.status.errorBudgetRemainingPercent - b.status.errorBudgetRemainingPercent)
    .slice(0, SLO_BURN_CAP);
  const startDate = new Date(now.getTime() - SLO_BURN_TREND_DAYS * 86_400_000);
  const objectives = await Promise.all(
    entries.map(async ({ objective, status }) => {
      const { snapshots } = await slo
        .getDailySnapshots({ objectiveId: objective.id, startDate, endDate: now })
        .catch(() => ({ snapshots: [] }));
      const ordered = [...snapshots].toSorted(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
      );
      return {
        title: clipLabel({ text: describeSloTarget({
          ...objective,
          healthCheckConfigurationId: status.healthCheckConfigurationId,
          healthCheckConfigurationName: status.healthCheckConfigurationName,
        }) }),
        remainingPercent: Math.min(
          100,
          Math.max(0, Math.round(status.errorBudgetRemainingPercent * 10) / 10),
        ),
        burnRate: status.burnRate === null ? null : Math.round(status.burnRate * 100) / 100,
        trend: burnTrend({ burnRates: ordered.map((snapshot) => snapshot.burnRate) }),
        label: describeSloPace({ burnRate: status.burnRate }),
        tone: burnTone({
          burnRate: status.burnRate,
          isBreaching: status.isBreaching,
          fastBurnMultiplier: objective.burnRateThresholds.fastBurnMultiplier,
        }),
      };
    }),
  );
  return { objectives };
}

const sloBurnWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "burn",
  surface: "entity-section",
  label: "SLO pace",
  description: "How fast the SLOs of the linked systems use up their allowed downtime.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: {
    procedure: "slo.getBulkObjectivesForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: { type: "list", items: { path: "objectives" }, maxItems: 5 },
    empty: { title: "No SLO", text: "The linked systems have no SLO." },
  },
  dtoSchema: burnSchema,
  async resolve({ context }) {
    return resolveBudgetBurn({ client: context.userClient, systemIds: context.systemIds });
  },
});

/** Register the SLO-owned embed widgets. */
export function registerSloEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [sloBudgetWidget, sloBudgetHome, sloBudgetOverview, sloBurnWidget]) {
    ext.register(widget);
  }
}
