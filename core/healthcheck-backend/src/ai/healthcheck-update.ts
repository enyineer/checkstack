import { z } from "zod";
import type { RpcClient, AuthUser } from "@checkstack/backend-api";
import {
  HealthCheckApi,
  UpdateHealthCheckConfigurationSchema,
  healthCheckAccess,
  type HealthCheckConfiguration,
  type CollectorDto,
  healthcheckAiTools,
  describeAssertionSet,
  describeHealthCheckDraft,
} from "@checkstack/healthcheck-common";
import { countLabel, formatDuration, normalizeAssertionSet, type AssertionSet, unknownName } from "@checkstack/common";
import {
  computeFieldDiff,
  diffConfig,
  type AiFieldDiff,
  type AiProposalPreview,
  type JsonSchemaNode,
} from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import {
  validateHealthcheckDraft,
  type HealthcheckProposeInput,
} from "./healthcheck-propose";

/**
 * Input for `healthcheck.update`: the id plus a PARTIAL configuration body. Only
 * the provided fields change; the rest are kept from the existing config. The
 * merged result is deep-validated before apply, exactly like create.
 */
export const HealthcheckUpdateInputSchema = z.object({
  id: z.string().min(1),
  body: UpdateHealthCheckConfigurationSchema,
});
export type HealthcheckUpdateInput = z.infer<typeof HealthcheckUpdateInputSchema>;

/** Output returned once a human applies the update (the updated config). */
export interface HealthcheckUpdateApplyResult {
  configuration: HealthCheckConfiguration;
}

/**
 * Merge a partial update body over the existing config into a full create-shaped
 * configuration, so it can run through the SAME deep validation as create.
 */
function mergeConfig({
  existing,
  body,
}: {
  existing: HealthCheckConfiguration;
  body: HealthcheckUpdateInput["body"];
}): HealthcheckProposeInput {
  return {
    name: body.name ?? existing.name,
    strategyId: body.strategyId ?? existing.strategyId,
    config: body.config ?? existing.config,
    intervalSeconds: body.intervalSeconds ?? existing.intervalSeconds,
    collectors: body.collectors ?? existing.collectors,
    ...((body.assignmentDefaults ?? existing.assignmentDefaults)
      ? { assignmentDefaults: body.assignmentDefaults ?? existing.assignmentDefaults }
      : {}),
  };
}

/** The rules of one check item as plain sentences ("" when it has none). */
function describeRules({
  assertions,
  collector,
}: {
  assertions: unknown;
  collector: CollectorDto | undefined;
}): string {
  let set: AssertionSet = [];
  try {
    set = normalizeAssertionSet(assertions ?? []);
  } catch {
    set = [];
  }
  const described = describeAssertionSet({
    set,
    assertable: collector?.result.assertable ?? [],
  });
  return [
    described.unhealthy.length > 0
      ? `Fails unless ${described.unhealthy.join(", and ")}`
      : "",
    described.degraded.length > 0
      ? `Degraded unless ${described.degraded.join(", and ")}`
      : "",
  ]
    .filter(Boolean)
    .join(". ");
}

/**
 * Readable before -> after lines for every check item whose rules change, so
 * the confirm card says "Status code is 200" instead of only the leaf paths of
 * the rule objects. Items are matched by their entry id.
 */
export function describeRuleChanges({
  before,
  after,
  collectors,
}: {
  before: HealthcheckProposeInput["collectors"];
  after: HealthcheckProposeInput["collectors"];
  collectors: ReadonlyArray<CollectorDto>;
}): AiFieldDiff[] {
  const byId = new Map(collectors.map((collector) => [collector.id, collector]));
  const beforeById = new Map((before ?? []).map((entry) => [entry.id, entry]));
  const afterById = new Map((after ?? []).map((entry) => [entry.id, entry]));
  const ids = [...new Set([...beforeById.keys(), ...afterById.keys()])];
  const diffs: AiFieldDiff[] = [];
  for (const id of ids) {
    const was = beforeById.get(id);
    const now = afterById.get(id);
    const collectorId = now?.collectorId ?? was?.collectorId ?? "";
    const collector = byId.get(collectorId);
    const beforeText = was ? describeRules({ assertions: was.assertions, collector }) : undefined;
    const afterText = now ? describeRules({ assertions: now.assertions, collector }) : undefined;
    if (beforeText === afterText) continue;
    diffs.push({
      path: `rules (${collector?.displayName ?? unknownName({ thing: "check item" })})`,
      label: `${collector?.displayName ?? unknownName({ thing: "check item" })} > Rules`,
      before: beforeText || undefined,
      after: afterText || undefined,
    });
  }
  return diffs;
}

/**
 * Before -> after of the check items, item by item (matched by entry id), with
 * the labels of each item's own settings. The rules are described apart, by
 * {@link describeRuleChanges}.
 */
export function describeCheckItemChanges({
  before,
  after,
  collectors,
}: {
  before: HealthcheckProposeInput["collectors"];
  after: HealthcheckProposeInput["collectors"];
  collectors: ReadonlyArray<CollectorDto>;
}): AiFieldDiff[] {
  const byId = new Map(collectors.map((collector) => [collector.id, collector]));
  const beforeById = new Map((before ?? []).map((entry) => [entry.id, entry]));
  const afterById = new Map((after ?? []).map((entry) => [entry.id, entry]));
  const diffs: AiFieldDiff[] = [];
  for (const id of new Set([...beforeById.keys(), ...afterById.keys()])) {
    const was = beforeById.get(id);
    const now = afterById.get(id);
    const collectorId = now?.collectorId ?? was?.collectorId ?? "";
    const collector = byId.get(collectorId);
    const name = collector?.displayName ?? unknownName({ thing: "check item" });
    const schema = collector?.configSchema as JsonSchemaNode | undefined;
    const path = `collectors (${id})`;
    if (!was || !now) {
      const text = (entry: typeof was): unknown =>
        entry && (Object.keys(entry.config ?? {}).length > 0 ? entry.config : "Default settings");
      diffs.push({
        path,
        label: `Check item ${name}`,
        before: text(was),
        after: text(now),
        ...(schema ? { schema } : {}),
      });
      continue;
    }
    if (was.collectorId !== now.collectorId) {
      diffs.push({
        path: `${path}.collectorId`,
        label: "Check item",
        before: byId.get(was.collectorId)?.displayName ?? unknownName({ thing: "check item" }),
        after: name,
      });
    }
    diffs.push(
      ...diffConfig({
        before: was.config ?? {},
        after: now.config ?? {},
        schema,
        path: `${path}.config`,
        label: name,
      }),
    );
  }
  return diffs;
}

/** Before -> after of everything but the check items. */
function describeSettingChanges({
  before,
  after,
  configSchema,
}: {
  before: HealthcheckProposeInput;
  after: HealthcheckProposeInput;
  configSchema: JsonSchemaNode;
}): AiFieldDiff[] {
  const settings = ({ collectors: _items, config: _config, ...rest }: HealthcheckProposeInput) =>
    rest;
  return [
    ...computeFieldDiff({ before: settings(before), after: settings(after) }).map(
      (entry): AiFieldDiff =>
        entry.path === "intervalSeconds" ? { ...entry, label: "Runs every" } : entry,
    ),
    ...diffConfig({
      before: before.config ?? {},
      after: after.config ?? {},
      schema: configSchema,
      path: "config",
    }),
  ];
}

/**
 * `healthcheck.update` - update an existing health-check configuration by id.
 *
 * `effect: "mutate"` - a non-destructive change, so it auto-applies in AUTO mode
 * and is confirm-gated in APPROVE mode, like `healthcheck.propose`. `dryRun`
 * merges the partial body over the live config and deep-validates the RESULT
 * (the same migrate-then-validate-strict path as create, including assertion
 * field/operator validation), so an invalid edit is rejected with a precise,
 * self-correcting error before apply.
 */
export function createHealthcheckUpdateTool(): RegisteredAiTool<
  HealthcheckUpdateInput,
  HealthcheckUpdateApplyResult
> {
  const dryRun = async ({
    input,
    rpcClient,
  }: {
    input: HealthcheckUpdateInput;
    principal: AuthUser;
    rpcClient: RpcClient;
  }): Promise<AiProposalPreview<HealthcheckUpdateInput>> => {
    const healthcheckClient = rpcClient.forPlugin(HealthCheckApi);
    const existing = await healthcheckClient.getConfiguration({ id: input.id });
    if (!existing) {
      throw new Error(
        `No health check found with id "${input.id}". List health checks first to get a valid id.`,
      );
    }
    const merged = mergeConfig({ existing, body: input.body });
    // Deep-validate the merged result (throws with structured detail if invalid,
    // including bad assertion fields/operators). Pass the id so the server
    // restores stored secrets before validating - `existing.config` is
    // redacted, so a kept `x-secret` field arrives blank and would otherwise
    // fail a required-secret check even for a name-only edit.
    const { strategy } = await validateHealthcheckDraft({
      input: merged,
      rpcClient,
      existingConfigurationId: input.id,
      existingCollectors: existing.collectors,
      checkTargets:
        input.body.config !== undefined || input.body.collectors !== undefined,
    });
    // before -> after diff over the updatable fields only (the existing config
    // also carries id/timestamps/paused that are not part of an update), plus
    // readable sentences for every check item whose rules change.
    const before = mergeConfig({ existing, body: {} });
    const rulesChanged =
      input.body.collectors !== undefined &&
      JSON.stringify(before.collectors ?? []) !== JSON.stringify(merged.collectors ?? []);
    const collectors: CollectorDto[] =
      rulesChanged || (merged.collectors?.length ?? 0) > 0
        ? await healthcheckClient.getCollectors({ strategyId: merged.strategyId })
        : [];
    const diff = [
      ...describeSettingChanges({
        before,
        after: merged,
        configSchema: strategy.configSchema as JsonSchemaNode,
      }),
      ...describeCheckItemChanges({
        before: before.collectors,
        after: merged.collectors,
        collectors,
      }),
      ...(rulesChanged
        ? describeRuleChanges({
            before: before.collectors,
            after: merged.collectors,
            collectors,
          })
        : []),
    ];
    // The same plain-language review the editor shows above Save.
    const draftLines = describeHealthCheckDraft({
      name: merged.name,
      strategyLabel: strategy.displayName,
      intervalSeconds: merged.intervalSeconds,
      collectors: merged.collectors ?? [],
      collectorInfo: (collectorId) => {
        const match = collectors.find((c) => c.id === collectorId);
        return match
          ? { label: match.displayName, assertable: match.result.assertable }
          : undefined;
      },
      assignmentDefaults: merged.assignmentDefaults,
      strategyThresholds: strategy.defaultStateThresholds,
    });
    const defaultsNote =
      input.body.assignmentDefaults === undefined
        ? ""
        : " Systems that follow the check's defaults get the new values; systems that override a setting keep their own.";
    return {
      summary: `Update health check "${merged.name}" (${strategy.displayName}, every ${formatDuration({ ms: merged.intervalSeconds * 1000 })}, ${countLabel({ count: merged.collectors?.length ?? 0, singular: "check item" })}). ${draftLines.join(" ")}${defaultsNote}`,
      payload: input,
      diff,
    };
  };

  return {
    id: healthcheckAiTools.update.id,
    label: "Update a health check",
    description:
      "Update an existing health-check configuration by id with a partial body (only provided fields change). assignmentDefaults (thresholds, recovery, locations, environments, notifications, retention) applies to every assigned system that follows the defaults; systems that override a setting keep it. The merged result is validated like create (use {{tool:healthcheck.getCapabilitySchema}} for exact config fields and assertable result fields + operators). Find the id with the health-check read tools first.",
    effect: "mutate",
    names: {
      id: { resource: "healthcheck.healthcheck", noun: "health check" },
      "body.assignmentDefaults.satelliteIds": { noun: "satellite", read: { procedure: "getSatellite", plugin: "satellite", args: { id: "$id" } } },
    },
    input: HealthcheckUpdateInputSchema,
    requiredAccessRules: [
      healthCheckAccess.configuration.manage.qualifiedId,
    ],
    dryRun,
    async execute({ input, rpcClient }) {
      const healthcheckClient = rpcClient.forPlugin(HealthCheckApi);
      const configuration = await healthcheckClient.updateConfiguration({
        id: input.id,
        body: input.body,
      });
      return { configuration };
    },
  };
}
