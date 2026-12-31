import { resolveText } from "@checkstack/common";
import { z } from "zod";
import {
  CHECKSTACK_API_VERSION,
  entityRefTo,
} from "@checkstack/gitops-common";
import { type EntityKindExtensionDefinition, type GitOpsKindExtensionPoint, type ReconcileContext } from "@checkstack/gitops-backend-api";
import {
  AnomalySettingsSchema,
  AnomalyFieldConfigSchema,
} from "@checkstack/anomaly-common";
import {
  healthcheckAnomalyExtensionDocs,
  systemAnomalyExtensionDocs,
} from "./anomaly-gitops-docs";
import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import type { AnomalyConfigWriter } from "./config-writes";

interface AnomalyGitOpsKindsDeps {
  /**
   * Lazy accessor — populated during init(), invoked at reconcile time. The
   * SAME write path the RPC router's `updateAnomalyConfig` /
   * `updateAnomalyAssignmentConfig` use, so a GitOps change drops the cached
   * anomaly / baseline lists exactly like a UI change.
   */
  getConfigWriter: () => AnomalyConfigWriter;
}

// ─── Shared schemas ─────────────────────────────────────────────────────────

/**
 * A reference to a Healthcheck entity. Constrained so YAML callers can't
 * accidentally point an anomaly override at a non-Healthcheck kind.
 */
const healthcheckRefSchema = entityRefTo({ kind: "Healthcheck" }).describe(
  "Reference to the Healthcheck this anomaly override applies to.",
);

// ─── Healthcheck → anomaly extension ────────────────────────────────────────
//
// Declares the *template-level* AnomalySettings for a Healthcheck. GitOps is
// the source of truth, so the entire AnomalySettings record is replaced.

const healthcheckAnomalyExtensionSchema = AnomalySettingsSchema.extend({
  enabled: AnomalySettingsSchema.shape.enabled.describe(
    "Turn anomaly detection for this check on or off (default true).",
  ),
  baselineWindow: AnomalySettingsSchema.shape.baselineWindow.describe(
    "How far back the baseline of normal behavior looks, in hours, days or weeks: 24h, 7d or 2w (default 7d).",
  ),
  notify: AnomalySettingsSchema.shape.notify.describe(
    "Notify the system's followers when an anomaly is confirmed (default true).",
  ),
  fieldOverrides: AnomalySettingsSchema.shape.fieldOverrides.describe(
    "Per result field overrides, keyed by the field name (for example responseTimeMs).",
  ),
})
  .optional()
  .describe("Anomaly detection defaults for this health check.");
type HealthcheckAnomalyExtension = z.infer<
  typeof healthcheckAnomalyExtensionSchema
>;

export function buildHealthcheckAnomalyExtension(
  deps: AnomalyGitOpsKindsDeps,
): EntityKindExtensionDefinition<HealthcheckAnomalyExtension> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "Healthcheck",
    namespace: "anomaly",
    specSchema: healthcheckAnomalyExtensionSchema,
    docs: healthcheckAnomalyExtensionDocs,

    reconcile: async ({
      extensionSpec,
      entityId,
      context,
    }: {
      extensionSpec: HealthcheckAnomalyExtension;
      entityId: string;
      context: ReconcileContext;
    }) => {
      if (!extensionSpec) return;
      await deps.getConfigWriter().updateTemplateConfig({
        configurationId: entityId,
        config: extensionSpec,
        caller: "internal",
      });
      context.logger.info(
        `GitOps: applied anomaly defaults to Healthcheck (id: ${entityId})`,
      );
    },
  };
}

// ─── System → anomaly extension ─────────────────────────────────────────────
//
// Declares per-assignment AnomalySettings overrides ("exceptions"), keyed by
// healthcheck ref. Lives under namespace `anomaly` on the System kind so the
// YAML naming mirrors the Healthcheck.anomaly extension.

const systemAnomalyEntrySchema = z.object({
  healthcheckRef: healthcheckRefSchema,
  enabled: z.boolean().optional().describe("Override: turn detection on or off for this system."),
  baselineWindow: z
    .string()
    .optional()
    .describe("Override: baseline window for this system, in hours, days or weeks: 24h, 7d or 2w."),
  notify: z.boolean().optional().describe("Override: notify on confirmed anomalies for this system."),
  fieldOverrides: z
    .record(z.string(), AnomalyFieldConfigSchema)
    .optional()
    .describe("Override: per result field settings, keyed by the field name."),
});

const systemAnomalyExtensionSchema = z.array(systemAnomalyEntrySchema).optional();

type SystemAnomalyExtension = z.infer<typeof systemAnomalyExtensionSchema>;

export function buildSystemAnomalyExtension(
  deps: AnomalyGitOpsKindsDeps,
): EntityKindExtensionDefinition<SystemAnomalyExtension> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    namespace: "anomaly",
    specSchema: systemAnomalyExtensionSchema,
    docs: systemAnomalyExtensionDocs,

    reconcile: async ({
      extensionSpec,
      entityId,
      context,
    }: {
      extensionSpec: SystemAnomalyExtension;
      entityId: string;
      context: ReconcileContext;
    }) => {
      // Omitted: this manifest does not manage the exceptions. A list is the
      // desired set, so an empty one removes them all.
      if (!extensionSpec) return;

      const writer = deps.getConfigWriter();
      const systemId = entityId;
      const listedIds = new Set<string>();

      for (const entry of extensionSpec) {
        const configurationId = await context.resolveEntityRef({
          apiVersion: entry.healthcheckRef.apiVersion,
          kind: entry.healthcheckRef.kind,
          entityName: entry.healthcheckRef.name,
        });
        if (!configurationId) {
          throw new Error(
            `Cannot resolve Healthcheck ref "${entry.healthcheckRef.name}" — anomaly overrides require the healthcheck to exist`,
          );
        }

        listedIds.add(configurationId);
        const { healthcheckRef: _ref, ...overrides } = entry;
        void _ref;

        await writer.updateAssignmentConfig({
          systemId,
          configurationId,
          config: overrides,
          caller: "internal",
        });

        context.logger.info(
          `GitOps: applied anomaly overrides for Healthcheck "${entry.healthcheckRef.name}" on System (id: ${systemId})`,
        );
      }

      const stored = await writer.listOverriddenConfigurationIds({ systemId });
      for (const configurationId of stored) {
        if (listedIds.has(configurationId)) continue;
        await writer.updateAssignmentConfig({
          systemId,
          configurationId,
          config: {},
          caller: "internal",
        });
        context.logger.info(
          `GitOps: removed anomaly overrides no longer listed (check ${configurationId}) on System (id: ${systemId})`,
        );
      }
    },
  };
}

// ─── Documentation ──────────────────────────────────────────────────────────

/**
 * Mirrors the unwrap helper in healthcheck-gitops-kinds — peels Optional /
 * Nullable / Default wrappers so we can introspect a collector's result
 * shape and enumerate its field names.
 */
function unwrapZodType(type: z.ZodTypeAny): z.ZodTypeAny {
  let current = type;
  while (current) {
    if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
      current = current.unwrap() as z.ZodTypeAny;
    } else if (current instanceof z.ZodDefault) {
      current = current._def.innerType as z.ZodTypeAny;
    } else if ("innerType" in current && typeof current.innerType === "function") {
      current = current.innerType() as z.ZodTypeAny;
    } else {
      break;
    }
  }
  return current;
}

/**
 * Register schema documentation for the anomaly extensions. Called from
 * anomaly-backend's `afterPluginsReady` once the kind registry and the
 * collector registry have been populated.
 *
 * The Healthcheck.anomaly.fieldOverrides documentation is registered
 * **per collector field**: each variant is gated on the matching
 * collectors[].config selection so the kind-registry browser can pre-populate
 * the available result fields once the user picks a collector.
 *
 * The System.anomaly[].fieldOverrides path can't be conditioned on a sibling
 * config (the collector lives on the referenced Healthcheck, not on the
 * System spec), so it falls back to a generic AnomalyFieldConfig variant.
 */
export function registerAnomalyGitOpsDocumentation({
  kindRegistry,
  collectorRegistry,
}: {
  kindRegistry: GitOpsKindExtensionPoint;
  collectorRegistry: CollectorRegistry;
}): void {
  // Per-collector, per-field variants conditioned on the chosen collector.
  for (const registered of collectorRegistry.getCollectors()) {
    const unwrapped = unwrapZodType(registered.collector.result.schema);
    if (!(unwrapped instanceof z.ZodObject)) continue;

    for (const fieldName of Object.keys(unwrapped.shape)) {
      kindRegistry.registerSpecSchemaDocumentation({
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        fieldPath: "anomaly.fieldOverrides",
        variantId: `${registered.qualifiedId}.field.${fieldName}`,
        label: `Field: ${fieldName}`,
        description: `Anomaly engine override for the "${fieldName}" result field of ${resolveText(registered.collector.label)}. The map key is "${fieldName}".`,
        schema: AnomalyFieldConfigSchema,
        conditions: [
          {
            fieldPath: "collectors[].config",
            variantIds: [registered.qualifiedId],
          },
        ],
      });
    }
  }

  // Generic fallback for the System extension — the relevant collector lives
  // on the referenced Healthcheck, so we can't gate on a sibling.
  kindRegistry.registerSpecSchemaDocumentation({
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    fieldPath: "anomaly[].fieldOverrides",
    label: "Anomaly field override",
    description:
      "Per-result-field overrides applied to the System ↔ Healthcheck assignment. The map key is the field path of the referenced healthcheck's result (e.g. \"cpu.usage\", \"latencyMs\").",
    schema: AnomalyFieldConfigSchema,
  });
}

// ─── Registration entry point ───────────────────────────────────────────────

export function registerAnomalyGitOpsKinds({
  kindRegistry,
  ...deps
}: AnomalyGitOpsKindsDeps & {
  kindRegistry: GitOpsKindExtensionPoint;
}): void {
  kindRegistry.registerKindExtension(
    buildHealthcheckAnomalyExtension(deps),
  );
  kindRegistry.registerKindExtension(
    buildSystemAnomalyExtension(deps),
  );
}
