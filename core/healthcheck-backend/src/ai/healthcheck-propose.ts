import { stringify as toYaml } from "yaml";
import type { RpcClient, AuthUser } from "@checkstack/backend-api";
import {
  HealthCheckApi,
  CreateHealthCheckConfigurationSchema,
  NotificationPolicySchema,
  StateThresholdsSchema,
  RecoverySecondsSchema,
  healthCheckAccess,
  type HealthCheckConfiguration,
  type HealthCheckStrategyDto,
  type CollectorDto,
  healthcheckAiTools,
  describeHealthCheckDraft,
} from "@checkstack/healthcheck-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { z } from "zod";
import { countLabel, formatDuration, unknownName } from "@checkstack/common";
import {
  buildPreviewDetails,
  type AiPreviewDetail,
  type AiProposalPreview,
  type JsonSchemaNode,
} from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { validateCollectorAssertions } from "./assertion-validation";
import {
  describeNotificationPolicy,
  describeRecoverySeconds,
  describeStateThresholds,
  validateAssignmentOptions,
} from "./assignment-options-validation";

/**
 * Input for the `healthcheck.propose` composite tool (plan OQ-6, Phase 5) - the
 * mirror of the flagship `automation.propose`. The model authors a structured
 * draft health-check configuration (the hard part of "NL -> health check");
 * this tool VALIDATES that draft against the live strategy/collector registries
 * via the published `validateConfiguration` RPC (the SAME deep migrate-then-
 * validate-strict path the create / gitops-apply path uses) and returns it for
 * a human to apply via the propose/apply gate. The shape reuses
 * `CreateHealthCheckConfigurationSchema` so the model is constrained to a valid
 * create skeleton (name, strategyId, config, intervalSeconds, collectors).
 */
export const HealthcheckProposeInputSchema =
  CreateHealthCheckConfigurationSchema.extend({
    /**
     * Optional: the id of a system to atomically assign + start the check on in
     * the SAME step (resolve a system name to its id with `catalog.listSystems`
     * first). When set, the check is created, assigned, and starts running
     * immediately. When omitted, the check is created but stays dormant until
     * the operator assigns it to a system.
     */
    assignToSystemId: z.string().optional(),
    /**
     * Optional per-assignment environment selector, only meaningful with
     * `assignToSystemId`. Omit (or null) to run once per environment the system
     * belongs to (the default fan-out) - this is almost always what you want.
     */
    environmentIds: z.array(z.string()).nullable().optional(),
    /**
     * Optional custom state thresholds for the NEW assignment, only valid with
     * `assignToSystemId` (the same schema `associateSystem` uses). Omit for the
     * defaults (consecutive: degraded after 2 failures, unhealthy after 5).
     * Setting them here avoids a separate `associateSystem` call per check.
     */
    stateThresholds: StateThresholdsSchema.optional(),
    /**
     * Optional notification policy for the NEW assignment, only valid with
     * `assignToSystemId` (the same schema `associateSystem` uses).
     */
    notificationPolicy: NotificationPolicySchema.optional(),
    /**
     * Optional recovery time for the NEW assignment, in seconds, only valid
     * with `assignToSystemId`: how long the check must stay healthy before its
     * problem closes. Omit or null for Automatic (about two runs, 2 to 30 min).
     */
    recoverySeconds: RecoverySecondsSchema.optional(),
  });

export type HealthcheckProposeInput = z.infer<
  typeof HealthcheckProposeInputSchema
>;

/** Output returned once a human applies the proposal (the created config). */
export interface HealthcheckProposeApplyResult {
  configuration: HealthCheckConfiguration;
}

class HealthcheckProposeValidationError extends Error {
  constructor(
    message: string,
    public readonly issues: Array<{ path: Array<string | number>; message: string }>,
  ) {
    super(message);
    this.name = "HealthcheckProposeValidationError";
  }
}

/**
 * Flatten structured validation issues into a single, model-actionable string.
 * The dry-run error surfaces to the model as plain text (a tool error), so the
 * detail must live IN the message - not just the `issues` array - for the model
 * to self-correct.
 */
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

/** The top-level field names a config JSON Schema declares; `undefined` when it declares none (a union, a free-form record). */
function declaredFields(schema: Record<string, unknown>): Set<string> | undefined {
  const properties = schema.properties;
  if (typeof properties !== "object" || properties === null) return undefined;
  return new Set(Object.keys(properties));
}

/**
 * Problems that make a VALID-looking draft probe nothing, which the strict
 * schema validation cannot see:
 *
 * - a config key the CURRENT schema does not declare. Validation migrates a
 *   draft as if it were a stored v1 config, and a migration that moved a field
 *   elsewhere (the HTTP strategy's `url`, now in the `healthcheck-http.request`
 *   collector) silently DROPS it, so `config: { url }` validated and created a
 *   check with an empty config and no target;
 * - no collector for a strategy whose every starting template has one (the
 *   target and the request live in the collector), so the check would run
 *   without probing anything.
 *
 * Pure, so the rule is unit-tested without the registries.
 */
export function draftTargetIssues({
  input,
  strategy,
  collectors,
}: {
  input: Pick<HealthcheckProposeInput, "config" | "collectors">;
  strategy: HealthCheckStrategyDto;
  /** The collectors available for the strategy (from `getCollectors`). */
  collectors: CollectorDto[];
}): Array<{ path: Array<string | number>; message: string }> {
  const issues: Array<{ path: Array<string | number>; message: string }> = [];
  const templateCollectorIds = [
    ...new Set(
      (strategy.templates ?? []).flatMap((template) =>
        template.collectors.map((entry) => entry.collectorId),
      ),
    ),
  ];
  const collectorHint =
    templateCollectorIds.length > 0
      ? ` Put the target in a collector instead (${templateCollectorIds.join(", ")}); get its config fields with healthcheck.getCapabilitySchema.`
      : " Get the strategy's config fields with healthcheck.getCapabilitySchema.";

  const strategyFields = declaredFields(strategy.configSchema);
  if (strategyFields) {
    for (const key of Object.keys(input.config ?? {})) {
      if (!strategyFields.has(key)) {
        issues.push({
          path: ["config", key],
          message: `"${key}" is not a setting of the ${strategy.displayName} check type, so it would be dropped and the check would not use it.${collectorHint}`,
        });
      }
    }
  }

  for (const [index, entry] of (input.collectors ?? []).entries()) {
    const collector = collectors.find((c) => c.id === entry.collectorId);
    const fields = collector ? declaredFields(collector.configSchema) : undefined;
    if (!collector || !fields) continue;
    for (const key of Object.keys(entry.config ?? {})) {
      if (!fields.has(key)) {
        issues.push({
          path: ["collectors", index, "config", key],
          message: `"${key}" is not a setting of the ${collector.displayName} check item, so it would be dropped. Get its config fields with healthcheck.getCapabilitySchema.`,
        });
      }
    }
  }

  const templates = strategy.templates ?? [];
  const everyTemplateHasCollector =
    templates.length > 0 &&
    templates.every((template) => template.collectors.length > 0);
  if (everyTemplateHasCollector && (input.collectors ?? []).length === 0) {
    issues.push({
      path: ["collectors"],
      message: `A ${strategy.displayName} check needs at least one check item: without one it runs but looks at nothing. Add ${templateCollectorIds.join(" or ")} with its config (for HTTP: collectorId "healthcheck-http.request", config { url }).`,
    });
  }
  return issues;
}

/**
 * The readable rows of a health-check proposal for its confirm card: names and
 * labels instead of ids, and the REAL target (each collector's settings, e.g.
 * the URL), so the reviewer never reads `strategyId` / `config: {}` / a system
 * UUID. Labels come from the strategy's and collectors' own config schemas.
 */
export function healthcheckProposeDetails({
  input,
  strategy,
  collectors,
  systemName,
  draftLines,
}: {
  input: HealthcheckProposeInput;
  strategy: HealthCheckStrategyDto;
  collectors: CollectorDto[];
  /** Display name of `assignToSystemId`, when set. */
  systemName?: string;
  /** `describeHealthCheckDraft` lines (the rule sentences are reused). */
  draftLines: string[];
}): AiPreviewDetail[] {
  const rows: AiPreviewDetail[] = [
    { label: "Name", value: input.name },
    { label: "Type", value: strategy.displayName },
    { label: "Runs every", value: formatDuration({ ms: input.intervalSeconds * 1000 }) },
    ...buildPreviewDetails({
      value: input.config,
      schema: strategy.configSchema as JsonSchemaNode,
    }),
  ];
  for (const entry of input.collectors ?? []) {
    const collector = collectors.find((c) => c.id === entry.collectorId);
    const name = collector?.displayName ?? unknownName({ thing: "check item" });
    const configRows = buildPreviewDetails({
      value: entry.config,
      schema: collector?.configSchema as JsonSchemaNode | undefined,
    });
    if (configRows.length === 0) {
      rows.push({ label: name, value: "Default settings" });
    }
    for (const row of configRows) {
      rows.push({ ...row, label: `${name} > ${row.label}` });
    }
  }
  for (const line of draftLines) {
    const rule = /^(.+?): (a run (?:fails|is Degraded) unless .+)$/.exec(line);
    if (rule) rows.push({ label: `${rule[1]} > Rule`, value: rule[2] });
  }
  rows.push({
    label: "Assigned to",
    value: input.assignToSystemId
      ? (systemName ?? unknownName({ thing: "system" }))
      : "Not assigned yet (the check will not run)",
  });
  if (input.assignToSystemId && input.environmentIds) {
    rows.push({
      label: "Environments",
      value: `${input.environmentIds.length} chosen environment${input.environmentIds.length === 1 ? "" : "s"}`,
    });
  }
  if (input.stateThresholds) {
    rows.push({
      label: "State thresholds",
      value: describeStateThresholds({ stateThresholds: input.stateThresholds }),
    });
  }
  if (input.recoverySeconds !== undefined) {
    rows.push({
      label: "Recovery time",
      value: describeRecoverySeconds({ recoverySeconds: input.recoverySeconds }),
    });
  }
  if (input.notificationPolicy) {
    rows.push({
      label: "Notifications",
      value: describeNotificationPolicy({
        notificationPolicy: input.notificationPolicy,
      }),
    });
  }
  return rows;
}

/**
 * Appended to a health-check propose summary (and echoed in the tool
 * description) when the draft is NOT being assigned: a health check only runs
 * once it is assigned to a system. The model should prefer to assign in the
 * same step by passing `assignToSystemId`.
 */
const UNASSIGNED_GUIDANCE =
  "This check is not assigned to a system yet, so it will not run. Prefer to assign it in the same step: resolve the target system's id with the catalog and pass it as assignToSystemId so the check is created, assigned, and started immediately. Otherwise, tell the operator to assign it to a system (Health Checks -> the check -> assign to a system) for it to start running.";

/**
 * Validate a drafted health-check configuration via the health-check plugin's
 * `validateConfiguration` RPC - the SAME deep migrate-then-validate-strict path
 * the create / gitops-apply path uses, so propose-time errors are identical to
 * apply-time errors (a wrong config type or unknown key now surfaces at propose
 * time, not just at apply). Throws a {@link HealthcheckProposeValidationError}
 * carrying every structured issue when the draft is invalid; on success
 * resolves the strategy + collector DTOs (via the published introspection RPCs)
 * so the caller can render a precise confirm card with human-readable names.
 */
export async function validateHealthcheckDraft({
  input,
  rpcClient,
  existingConfigurationId,
  existingCollectors,
  checkTargets = true,
}: {
  input: HealthcheckProposeInput;
  rpcClient: RpcClient;
  /**
   * When validating an UPDATE, the id of the config being edited. The server
   * restores that config's stored secrets before validating, so a kept secret
   * (redacted out of the read) does not fail a required-secret check. Omit for
   * a create draft, where blank secrets stay required.
   */
  existingConfigurationId?: string;
  /** When validating an UPDATE: the check items as they were read. */
  existingCollectors?: HealthcheckProposeInput["collectors"];
  /**
   * Run {@link draftTargetIssues} (default true). An update that does not touch
   * `config` or `collectors` skips it, so a name-only edit of an old check is
   * never blocked by its stored shape.
   */
  checkTargets?: boolean;
}): Promise<{ strategy: HealthCheckStrategyDto; collectors: CollectorDto[] }> {
  const healthcheckClient = rpcClient.forPlugin(HealthCheckApi);

  // Deep validation authority: identical to apply-time / gitops-apply.
  const validation = await healthcheckClient.validateConfiguration({
    name: input.name,
    strategyId: input.strategyId,
    config: input.config,
    intervalSeconds: input.intervalSeconds,
    collectors: input.collectors,
    assignmentDefaults: input.assignmentDefaults,
    ...(existingConfigurationId ? { existingConfigurationId } : {}),
  });
  if (!validation.valid) {
    throw new HealthcheckProposeValidationError(
      `The drafted health check is invalid: ${formatIssues(validation.errors)}`,
      validation.errors,
    );
  }

  // Valid: resolve human-readable DTOs for the confirm card. The strategy is
  // guaranteed to exist (validation passed), so a missing DTO would be a
  // registry/introspection mismatch - fall back to the raw id rather than
  // failing the (already-valid) proposal.
  const strategies = await healthcheckClient.getStrategies();
  const strategy: HealthCheckStrategyDto = strategies.find(
    (s) => s.id === input.strategyId,
  ) ?? {
    id: input.strategyId,
    displayName: unknownName({ thing: "check type" }),
    category: "other",
    categoryLabel: "Other",
    connectionIsTheCheck: false,
    example: "a web address",
    categoryOrder: 99,
    configSchema: {},
  };

  const availableCollectors = input.collectors?.length
    ? await healthcheckClient.getCollectors({ strategyId: input.strategyId })
    : [];
  const resolvedCollectors: CollectorDto[] = [];
  for (const entry of input.collectors ?? []) {
    const collector = availableCollectors.find(
      (c) => c.id === entry.collectorId,
    );
    if (collector) resolvedCollectors.push(collector);
  }

  // Validate the rules against each collector's RESULT CONTRACT (the same
  // `validateCollectorAssertions` the save path and GitOps run) so the model
  // gets a precise, self-correcting error before the confirm card.
  const contractsById = new Map<string, CollectorDto["result"]>();
  for (const collector of availableCollectors) {
    contractsById.set(collector.id, collector.result);
  }
  // A draft that validates but would probe nothing (a moved field silently
  // dropped by migration, or no collector where the target lives in one).
  const targetIssues = checkTargets
    ? draftTargetIssues({ input, strategy, collectors: availableCollectors })
    : [];
  if (targetIssues.length > 0) {
    throw new HealthcheckProposeValidationError(
      `The drafted health check would not probe its target: ${formatIssues(targetIssues)}`,
      targetIssues,
    );
  }

  const assertionIssues = validateCollectorAssertions({
    collectors: input.collectors,
    stored: existingCollectors,
    contractsById,
  });
  if (assertionIssues.length > 0) {
    throw new HealthcheckProposeValidationError(
      `The drafted health check has invalid assertions: ${formatIssues(assertionIssues)}`,
      assertionIssues,
    );
  }

  return { strategy, collectors: resolvedCollectors };
}

/**
 * The display name of the system a proposal assigns to, for the review
 * summary. Falls back to the id when the catalog cannot resolve it (the
 * assignment itself is authorized and validated at apply time).
 */
async function resolveSystemName({
  rpcClient,
  systemId,
}: {
  rpcClient: RpcClient;
  systemId: string;
}): Promise<string> {
  try {
    const system = await rpcClient.forPlugin(CatalogApi).getSystem({ systemId });
    return system?.name ?? unknownName({ thing: "system" });
  } catch {
    return systemId;
  }
}

/**
 * Pull the script source out of a collector config entry, if any. Inline-script
 * (TS) and shell `script` collectors carry their source under `script` or
 * `source`; we surface it on the confirm card so the human reviewing the
 * proposal sees exactly what code would run. Returns undefined for non-script
 * collectors.
 */
export function extractCollectorScriptSource(
  config: Record<string, unknown>,
): string | undefined {
  const candidate = config.script ?? config.source;
  return typeof candidate === "string" ? candidate : undefined;
}

/**
 * `healthcheck.propose` - the mirror of `automation.propose` (plan OQ-6,
 * Phase 5): natural language -> validated draft health check -> human applies.
 * The AI NEVER silently creates a health check. `dryRun` validates the draft
 * against the live registries WITHOUT mutating; the actual `createConfiguration`
 * happens only at `apply`, behind the propose/apply token gate.
 *
 * `effect: "mutate"` - creating a health-check configuration is a
 * non-destructive create, so it auto-applies in AUTO mode and is confirm-gated
 * in APPROVE mode via the Phase 4 permission machinery, exactly like
 * `automation.propose`. It is NOT `destructive`.
 *
 * Authorization: a SINGLE `requiredAccessRules` of `healthcheck.healthcheck.manage`
 * (one rule, so the framework's AND-gate is correct - the same privilege the UI
 * create form requires), and the propose/apply service re-checks `isAllowed` at
 * BOTH propose and apply time. The underlying RPC calls use the USER-SCOPED
 * client passed at call time, so handler-side authorization (access rules AND
 * per-resource/team scoping) is enforced exactly as a direct UI/RPC call; the
 * resolver gate + the propose/apply re-check are the additional authorization
 * authority for this composite tool, identical to `automation.propose`.
 */
export function createHealthcheckProposeTool(): RegisteredAiTool<
  HealthcheckProposeInput,
  HealthcheckProposeApplyResult
> {
  const dryRun = async ({
    input,
    rpcClient,
  }: {
    input: HealthcheckProposeInput;
    principal: AuthUser;
    rpcClient: RpcClient;
  }): Promise<AiProposalPreview<HealthcheckProposeInput>> => {
    // Per-assignment options (thresholds, notification policy) are checked
    // locally first so their issues can be reported TOGETHER with any
    // configuration issues: the model fixes everything in one round.
    const assignmentIssues = validateAssignmentOptions({
      assignToSystemId: input.assignToSystemId,
      stateThresholds: input.stateThresholds,
      notificationPolicy: input.notificationPolicy,
      recoverySeconds: input.recoverySeconds,
    });

    // Validate the draft against the live strategy/collector registries WITHOUT
    // creating anything (the same registries the UI pickers read).
    let resolved: Awaited<ReturnType<typeof validateHealthcheckDraft>>;
    try {
      resolved = await validateHealthcheckDraft({ input, rpcClient });
    } catch (error) {
      if (
        error instanceof HealthcheckProposeValidationError &&
        assignmentIssues.length > 0
      ) {
        const issues = [...error.issues, ...assignmentIssues];
        throw new HealthcheckProposeValidationError(
          `The drafted health check is invalid: ${formatIssues(issues)}`,
          issues,
        );
      }
      throw error;
    }
    if (assignmentIssues.length > 0) {
      throw new HealthcheckProposeValidationError(
        `The drafted health check assignment is invalid: ${formatIssues(assignmentIssues)}`,
        assignmentIssues,
      );
    }
    const { strategy, collectors } = resolved;

    const scriptCollectors = (input.collectors ?? []).filter((entry) =>
      extractCollectorScriptSource(entry.config),
    );

    // Render the full draft for human review: the configuration fields plus the
    // resolved strategy/collector names and any script source.
    const yaml = toYaml({
      healthCheck: {
        name: input.name,
        strategy: strategy.displayName,
        strategyId: input.strategyId,
        intervalSeconds: input.intervalSeconds,
        config: input.config,
        ...(input.assignmentDefaults
          ? { assignmentDefaults: input.assignmentDefaults }
          : {}),
        ...(input.collectors?.length
          ? {
              collectors: input.collectors.map((entry) => {
                const match = collectors.find(
                  (c) => c.id === entry.collectorId,
                );
                return {
                  collector: match?.displayName ?? unknownName({ thing: "check item" }),
                  collectorId: entry.collectorId,
                  config: entry.config,
                  ...(entry.assertions?.length
                    ? { assertions: entry.assertions }
                    : {}),
                };
              }),
            }
          : {}),
      },
      ...(input.assignToSystemId
        ? {
            assignment: {
              systemId: input.assignToSystemId,
              ...(input.environmentIds === undefined
                ? {}
                : { environmentIds: input.environmentIds }),
              stateThresholds: input.stateThresholds ?? "default",
              notificationPolicy: input.notificationPolicy ?? "default",
              recoverySeconds: input.recoverySeconds ?? "automatic",
            },
          }
        : {}),
    });

    const collectorCount = input.collectors?.length ?? 0;
    const scriptNote =
      scriptCollectors.length > 0
        ? ` (includes ${scriptCollectors.length} script collector${scriptCollectors.length === 1 ? "" : "s"})`
        : "";
    const thresholdsNote = input.stateThresholds
      ? ` State thresholds: ${describeStateThresholds({ stateThresholds: input.stateThresholds })}.`
      : "";
    const policyNote = input.notificationPolicy
      ? ` Notifications: ${describeNotificationPolicy({ notificationPolicy: input.notificationPolicy })}.`
      : "";
    const recoveryNote =
      input.recoverySeconds === undefined
        ? ""
        : ` Recovery time: ${describeRecoverySeconds({ recoverySeconds: input.recoverySeconds })}.`;
    const assignmentNote = input.assignToSystemId
      ? ` Then assign it to the selected system and start it immediately - it runs once per environment the system belongs to.${thresholdsNote}${recoveryNote}${policyNote}`
      : ` ${UNASSIGNED_GUIDANCE}`;
    const systemName = input.assignToSystemId
      ? await resolveSystemName({ rpcClient, systemId: input.assignToSystemId })
      : undefined;
    // The same plain-language review the editor shows above Save.
    const draftLines = describeHealthCheckDraft({
      name: input.name,
      strategyLabel: strategy.displayName,
      intervalSeconds: input.intervalSeconds,
      collectors: input.collectors ?? [],
      collectorInfo: (collectorId) => {
        const match = collectors.find((c) => c.id === collectorId);
        return match
          ? { label: match.displayName, assertable: match.result.assertable }
          : undefined;
      },
      assignmentDefaults: input.assignmentDefaults,
      strategyThresholds: strategy.defaultStateThresholds,
      systemNames: systemName ? [systemName] : [],
    });
    const summary = `Create health check "${input.name}" of type "${strategy.displayName}" with ${countLabel({ count: collectorCount, singular: "check item" })}, running every ${input.intervalSeconds}s${scriptNote}. ${draftLines.join(" ")}${assignmentNote}`;

    return {
      summary,
      // The validated, ready-to-apply payload captured at propose time. The
      // chat confirm card / editor seeds from this; the YAML is for display.
      payload: { ...input, yaml } as HealthcheckProposeInput & { yaml: string },
      // What the confirm card shows: names, labels and the real target (each
      // collector's settings), never raw ids or an empty `config`.
      details: healthcheckProposeDetails({
        input,
        strategy,
        collectors,
        systemName,
        draftLines,
      }),
    };
  };

  return {
    id: healthcheckAiTools.propose.id,
    label: "Propose a health check",
    description:
      'Create a health check from a drafted configuration (strategy, collectors, interval, and any inline script source). The draft is validated first and an invalid one is rejected with the reasons. Prefer the HTTP strategy for anything reachable over HTTP(S): for a plain URL, use strategyId "http" with the "healthcheck-http.request" collector (config { url }) and assert on statusCode. Author a script health check only when the user asks for a script or no built-in strategy fits the target. To make the check actually run, pass assignToSystemId so it is created and assigned in one step (resolve the system\'s id with {{tool:catalog.listSystems}} first; create the system with {{tool:catalog.createSystem}} if it does not exist). With assignToSystemId you can also pass stateThresholds (when the check counts as degraded or unhealthy), recoverySeconds (how long it must stay healthy before its problem closes; omit for Automatic) and notificationPolicy for that new assignment in the same call, so no separate {{tool:healthcheck.associateSystem}} call is needed; omit them for the defaults. For a check several systems share, put the shared settings in assignmentDefaults (thresholds, recovery time, locations, environments, notifications, retention): every system follows them unless it overrides a setting. Most systems have exactly one check. If you do not know what an endpoint returns, call {{tool:ai.probeUrl}} first to inspect its status code and body, then assert on the real response. For a script health check, test it with {{tool:healthcheck.testScript}} first. Use {{tool:healthcheck.getCapabilitySchema}} to get exact collector config fields AND the assertable result fields + valid operators before drafting assertions (assertion field must be a result-schema field like statusCode, operator must be a full word like equals/greaterThan, never an abbreviation).',
    effect: "mutate",
    names: { "assignmentDefaults.satelliteIds": { noun: "satellite", read: { procedure: "getSatellite", plugin: "satellite", args: { id: "$id" } } } },
    input: HealthcheckProposeInputSchema,
    requiredAccessRules: [
      healthCheckAccess.configuration.manage.qualifiedId,
    ],
    dryRun,
    async execute({ input, rpcClient }) {
      // Only reached via `apply` (the propose/apply token gate). The create
      // handler runs its own zod + registry validation; re-validating the
      // server-stored payload against the input schema is already done by the
      // propose/apply service before we get here.
      const healthcheckClient = rpcClient.forPlugin(HealthCheckApi);
      const configurationInput = {
        name: input.name,
        strategyId: input.strategyId,
        config: input.config,
        intervalSeconds: input.intervalSeconds,
        collectors: input.collectors,
        assignmentDefaults: input.assignmentDefaults,
      };

      // When a target system is named, atomically create AND assign so the
      // check starts running immediately - no dormant, unassigned check. The
      // user-scoped client enforces `catalog.system` manage on that system.
      if (input.assignToSystemId) {
        const configuration = await healthcheckClient.createAndAssign({
          configuration: configurationInput,
          systemId: input.assignToSystemId,
          environmentIds: input.environmentIds,
          stateThresholds: input.stateThresholds,
          notificationPolicy: input.notificationPolicy,
          recoverySeconds: input.recoverySeconds,
        });
        return { configuration };
      }

      const configuration =
        await healthcheckClient.createConfiguration(configurationInput);
      return { configuration };
    },
  };
}
