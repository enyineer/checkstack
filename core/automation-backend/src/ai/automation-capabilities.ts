import { type RpcClient } from "@checkstack/backend-api";
import { resolveText, toJsonSchema } from "@checkstack/common";
import {
  AutomationApi,
  CloseArtifactConfigSchema,
  FindArtifactConfigSchema,
  automationAccess,
  automationAiTools,
  sampleEventPayload,
  type OutcomeInfo,
  ACTION_KIND_LABELS,
} from "@checkstack/automation-common";
import {
  type GetCapabilitySchemaOutput,
  type ListCapabilitiesOutput,
  GetCapabilitySchemaOutputSchema,
  ListCapabilitiesOutputSchema,
  applyCapabilitySizeGate,
  summarizeConfigSchema,
  type RawCapabilityEntry,
} from "@checkstack/ai-common";
import { z } from "zod";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";

/**
 * The single access rule that authorizes BOTH automation capability tools: the
 * automation read rule. These are single-context tools (automation only), so the
 * resolver gate maps directly to the rule that gates the underlying RPCs - no
 * in-execute per-context re-check is needed. The fan-out uses the USER-SCOPED
 * client passed at call time, so handler-side authorization (access rules AND
 * per-resource/team scope) is enforced exactly as a direct UI/RPC call.
 */
const AUTOMATION_READ_RULE = automationAccess.read.qualifiedId;

/**
 * A fully-derived catalog entry that ALSO carries its full config JSON Schema.
 * `automation.listCapabilities` size-gates the summary out of
 * `RawCapabilityEntry`; `automation.getCapabilitySchema` reads `configSchema`
 * from the same source to return one kind's full schema intact. Keeping both on
 * one row means a single fan-out powers both tools.
 */
interface AutomationCatalogEntry extends RawCapabilityEntry {
  configSchema: Record<string, unknown>;
  /** Access rules the runAs must hold to use this kind (triggers and actions). */
  requiredAccessRules?: string[];
}

/** Placeholder ids an example target uses; the agent replaces them. */
const EXAMPLE_GROUP_ID = "REPLACE_WITH_GROUP_ID";
const EXAMPLE_SYSTEM_ID = "REPLACE_WITH_SYSTEM_ID";

/** An example target over the first dimension the outcome supports. */
function exampleTarget(outcome: OutcomeInfo): Record<string, unknown> {
  if (outcome.targetDimensions.includes("groups")) {
    return {
      groups: [EXAMPLE_GROUP_ID],
      ...(outcome.targetDimensions.includes("systems")
        ? { exclude: { systems: [EXAMPLE_SYSTEM_ID] } }
        : {}),
    };
  }
  const dimension = outcome.targetDimensions[0] ?? "systems";
  return { [dimension]: [`REPLACE_WITH_${dimension.toUpperCase().replace(/S$/, "")}_ID`] };
}

/** The outcome's parameters as a believable example (or none). */
function exampleConfig(outcome: OutcomeInfo): Record<string, unknown> | undefined {
  if (!outcome.paramsSchema) return undefined;
  const config = sampleEventPayload(outcome.paramsSchema);
  return Object.keys(config).length > 0 ? config : undefined;
}

/**
 * A complete outcome TRIGGER as it goes into `definition.triggers`: the
 * outcome id as `event`, a target, the behavior and (when it has params)
 * a config built from its params schema.
 */
export function exampleOutcomeTrigger(outcome: OutcomeInfo): Record<string, unknown> {
  const config = exampleConfig(outcome);
  return {
    event: outcome.qualifiedId,
    target: exampleTarget(outcome),
    behavior: "each",
    ...(config ? { config } : {}),
    for: { minutes: 5 },
  };
}

/** A complete outcome CONDITION as it goes into `definition.conditions`. */
export function exampleOutcomeCondition(outcome: OutcomeInfo): Record<string, unknown> {
  const config = exampleConfig(outcome);
  // Prefer "this run's system" over hard-coded ids when the outcome accepts
  // systems: it resolves per run to the system the run is about.
  const subject = outcome.targetDimensions.includes("systems");
  return {
    outcome: {
      id: outcome.qualifiedId,
      target: subject ? { subject: true } : exampleTarget(outcome),
      match: "any",
      ...(subject ? { ifNoSubject: "fail" } : {}),
      ...(config ? { config } : {}),
    },
  };
}

/** The catalog rows of one outcome: a trigger entry and / or a condition entry. */
export function outcomeCatalogEntries(outcome: OutcomeInfo): AutomationCatalogEntry[] {
  const configSchema = outcome.paramsSchema ?? {};
  const configSummary = summarizeConfigSchema({ configSchema: outcome.paramsSchema });
  const rows: AutomationCatalogEntry[] = [];
  if (!outcome.conditionOnly) {
    rows.push({
      id: outcome.qualifiedId,
      displayName: outcome.label,
      description: `${outcome.description ?? outcome.label}.${outcome.keywords?.length ? ` Also called: ${outcome.keywords.map((keyword) => resolveText(keyword)).join(", ")}.` : ""} Outcome trigger: put the id in event and add a target (${outcome.targetDimensions.join(", ")}). Behaviors: ${outcome.behaviors.join(", ")}.`,
      role: "outcome_trigger",
      category: outcome.domain,
      configSchema,
      configSummary,
      outcome: {
        domain: outcome.domain,
        targetDimensions: [...outcome.targetDimensions],
        behaviors: [...outcome.behaviors],
        ...(outcome.conditionLabel ? { conditionLabel: outcome.conditionLabel } : {}),
      },
      example: exampleOutcomeTrigger(outcome),
    });
  }
  if (outcome.condition && outcome.conditionLabel) {
    rows.push({
      id: outcome.qualifiedId,
      displayName: outcome.conditionLabel,
      description: `Outcome condition: true when "${outcome.conditionLabel}" holds for any (default) or all of the targeted systems${outcome.supportsHeldSince ? "; may take a for" : ""}. Wrap it in not to stay quiet while it holds.${outcome.targetDimensions.includes("systems") ? " Prefer target { subject: true } (this run's system) over hard-coded systems; set ifNoSubject for runs about no system." : ""}`,
      role: "outcome_condition",
      category: outcome.domain,
      configSchema,
      configSummary,
      outcome: {
        domain: outcome.domain,
        targetDimensions: [...outcome.targetDimensions],
        conditionLabel: outcome.conditionLabel,
        conditionFor: outcome.supportsHeldSince,
      },
      example: exampleOutcomeCondition(outcome),
    });
  }
  return rows;
}

/**
 * Built-in step kinds an agent cannot discover from a registry: their config
 * schema (the same zod schema the definition parses) and a complete example
 * step. Listed after the registry rows.
 */
export function builtinStepCatalogEntries(): AutomationCatalogEntry[] {
  const findSchema = toJsonSchema(FindArtifactConfigSchema);
  const closeSchema = toJsonSchema(CloseArtifactConfigSchema);
  return [
    {
      id: "find_artifact",
      displayName: ACTION_KIND_LABELS.find_artifact,
      description:
        "Step that continues work an earlier run started: finds the newest result of a type (from this_automation, any_automation the runAs can read, or one automation id), by key subject (this run's system), a key template, or any key, in state open (default), closed or any. Later steps read the match like the result of an action: this step's id, then the local type name (the example of close_artifact shows it); empty when nothing matched. Needs an id. Its output can feed set_subject and close_artifact.",
      role: "step",
      configSchema: findSchema,
      configSummary: summarizeConfigSchema({ configSchema: findSchema }),
      example: {
        id: "open_issue",
        find_artifact: {
          type: "integration-jira.issue",
          from: "this_automation",
          key: "subject",
          state: "open",
        },
      },
    },
    {
      id: "close_artifact",
      displayName: ACTION_KIND_LABELS.close_artifact,
      description:
        "Step that marks a result of THIS automation closed, so later find_artifact steps for open results no longer match it (for example after resolving the Jira issue a recovery run found). Names the result like any reference, by the id of a producing or find_artifact step and the local type name, as in the example. Nothing happens when it is empty or already closed. Result types with closesWhen close on their own.",
      role: "step",
      configSchema: closeSchema,
      configSummary: summarizeConfigSchema({ configSchema: closeSchema }),
      example: {
        id: "close_issue",
        close_artifact: { artifact: "{{ artifacts.open_issue.issue }}" },
      },
    },
  ];
}

/**
 * Fetch + normalize every automation capability (triggers + actions +
 * artifact-types) into rows carrying both the compact summary and the full
 * config schema. Pure mapping over the registry DTOs; the only I/O is the
 * user-scoped client fan-out.
 */
async function fetchCatalog({
  rpcClient,
}: {
  rpcClient: RpcClient;
}): Promise<AutomationCatalogEntry[]> {
  const automationClient = rpcClient.forPlugin(AutomationApi);
  const [triggers, actions, artifactTypes, outcomes] = await Promise.all([
    automationClient.listTriggers(),
    automationClient.listActions(),
    automationClient.listArtifactTypes(),
    automationClient.listOutcomes(),
  ]);
  const rows: AutomationCatalogEntry[] = [];
  // Outcomes first: the guidance prefers an outcome over event + filter.
  for (const outcome of outcomes.items) {
    rows.push(...outcomeCatalogEntries(outcome));
  }
  for (const trigger of triggers.items) {
    // An outcome trigger is listed once, as its outcome_trigger entry.
    if (trigger.outcome) continue;
    rows.push({
      id: trigger.qualifiedId,
      displayName: trigger.displayName,
      description: trigger.description,
      role: "trigger",
      category: trigger.category,
      ...(trigger.providesSubject ? { providesSubject: trigger.providesSubject } : {}),
      // Triggers carry an optional `configSchema`; the always-present
      // `payloadSchema` describes the emitted event, not the config form.
      configSchema: trigger.configSchema ?? {},
      requiredAccessRules: trigger.requiredAccessRules,
      configSummary: summarizeConfigSchema({
        configSchema: trigger.configSchema,
      }),
    });
  }
  for (const action of actions.items) {
    rows.push({
      id: action.qualifiedId,
      displayName: action.displayName,
      description: action.description,
      role: "action",
      category: action.category,
      configSchema: action.configSchema,
      requiredAccessRules: action.requiredAccessRules,
      configSummary: summarizeConfigSchema({
        configSchema: action.configSchema,
      }),
    });
  }
  for (const artifactType of artifactTypes.items) {
    rows.push({
      id: artifactType.qualifiedId,
      displayName: artifactType.displayName,
      description: artifactType.description,
      role: "artifact-type",
      configSchema: artifactType.schema,
      configSummary: summarizeConfigSchema({
        configSchema: artifactType.schema,
      }),
      ...(artifactType.closesWhen
        ? {
            description: `${artifactType.description ?? ""} Closes on its own ${artifactType.closesWhen.description}.`.trim(),
          }
        : {}),
    });
  }
  rows.push(...builtinStepCatalogEntries());
  return rows;
}

const AutomationListCapabilitiesInputSchema = z.object({});
type AutomationListCapabilitiesInput = z.infer<
  typeof AutomationListCapabilitiesInputSchema
>;

const AutomationGetCapabilitySchemaInputSchema = z.object({
  /** The fully-qualified kind id from an `automation.listCapabilities` entry. */
  kind: z.string().min(1),
});
type AutomationGetCapabilitySchemaInput = z.infer<
  typeof AutomationGetCapabilitySchemaInputSchema
>;

/**
 * `automation.listCapabilities` - the broad, size-gated automation catalog:
 * triggers + actions + artifact types. Sourced from the automation
 * registry-introspection RPCs (`listTriggers`/`listActions`/`listArtifactTypes`).
 * Each entry returns id, displayName, a short description, and a COMPACT config
 * summary (field names + types + required), gated so the broad catalog stays
 * small. `effect: "read"`.
 *
 * Authorization: gated directly by the automation read rule. The fan-out goes
 * through the user-scoped client passed at call time; handler authz applies.
 */
export function createAutomationListCapabilitiesTool(): RegisteredAiTool<
  AutomationListCapabilitiesInput,
  ListCapabilitiesOutput
> {
  return {
    id: automationAiTools.listCapabilities.id,
    label: "List what automations can use",
    description:
      "List the available automation capability kinds: outcome triggers and outcome conditions (purpose-specific, over a target of systems; prefer these), triggers, actions, artifact types and the built-in find_artifact / close_artifact steps (role step, each with an example). These are automation capabilities, not health-check ones ({{tool:healthcheck.listCapabilities}} lists those). Returns each kind's id, name, short description, and a compact config summary (field names + types + required). The summary is omitted for large catalogs (truncated=true) - pull one kind's full schema with {{tool:automation.getCapabilitySchema}} before configuring it.",
    effect: "read",
    input: AutomationListCapabilitiesInputSchema,
    output: ListCapabilitiesOutputSchema,
    requiredAccessRules: [AUTOMATION_READ_RULE],
    async execute({ rpcClient }) {
      const rows = await fetchCatalog({ rpcClient });
      const stripped: RawCapabilityEntry[] = rows.map(
        ({ configSchema: _schema, ...rest }) => rest,
      );
      const { entries, truncated } = applyCapabilitySizeGate({
        entries: stripped,
      });
      return { context: "automation", entries, truncated };
    },
  };
}

/**
 * `automation.getCapabilitySchema` - the FULL config JSON Schema for ONE
 * automation kind (trigger/action/artifact-type), returned intact (the same
 * schema that powers the UI config form). The two-level design keeps
 * `automation.listCapabilities` small while giving the model precise, complete
 * detail only for the specific kind it is configuring. Automation kinds are NOT
 * collectors, so there is no result schema or assertion-operator vocabulary
 * (those are healthcheck-collector-only). `effect: "read"`; gated identically to
 * `automation.listCapabilities`.
 */
export function createAutomationGetCapabilitySchemaTool(): RegisteredAiTool<
  AutomationGetCapabilitySchemaInput,
  GetCapabilitySchemaOutput
> {
  return {
    id: "automation.getCapabilitySchema",
    label: "Look up the settings of a trigger or action",
    description:
      "Return the full config JSON Schema for one automation capability kind (a trigger, action or artifact type), identified by the id from {{tool:automation.listCapabilities}}. For a health-check strategy or collector use {{tool:healthcheck.getCapabilitySchema}} instead. Use this to get exact field shapes, types, required fields, and enums before drafting a config.",
    effect: "read",
    input: AutomationGetCapabilitySchemaInputSchema,
    output: GetCapabilitySchemaOutputSchema,
    requiredAccessRules: [AUTOMATION_READ_RULE],
    async execute({ input, rpcClient }) {
      const rows = await fetchCatalog({ rpcClient });
      // An outcome is both a trigger and a condition under one id; the
      // params schema is the same, the trigger entry (when any) comes first.
      const match = rows.find((row) => row.id === input.kind);
      if (!match) {
        const known = rows.map((row) => row.id).join(", ");
        throw new Error(
          `Unknown automation capability kind "${input.kind}". Known kinds: ${known || "(none)"}.`,
        );
      }
      const result: GetCapabilitySchemaOutput = {
        context: "automation",
        id: match.id,
        displayName: match.displayName,
        description: match.description,
        role: match.role,
        configSchema: match.configSchema,
        ...(match.requiredAccessRules && match.requiredAccessRules.length > 0
          ? { requiredAccessRules: match.requiredAccessRules }
          : {}),
        ...(match.outcome ? { outcome: match.outcome } : {}),
        ...(match.example === undefined ? {} : { example: match.example }),
      };
      return result;
    },
  };
}
