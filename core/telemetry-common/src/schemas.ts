import { z } from "zod";
import { TelemetrySignalSchema } from "./signal-model";

/**
 * Source-instance domain schemas. A telemetry SOURCE INSTANCE is a configured
 * way telemetry enters the platform (a Prometheus-style poller, a vendor
 * webhook, a socket listener), created from a contributed SOURCE TYPE and
 * bound to one target stream per signal it emits.
 *
 * Instances are their own team-scopable resource (`telemetry.source`):
 * creating or re-binding one ADDITIONALLY requires manage on every bound
 * stream, enforced through the owning sink's `assertBindable` - the platform
 * never learns what a stream is.
 */

export const MAX_SOURCE_NAME_CHARS = 255;
export const MAX_SOURCE_DESCRIPTION_CHARS = 2000;
/** Upper bound on a pull interval override (one day). */
export const MAX_SOURCE_INTERVAL_SECONDS = 86_400;
/** Upper bound on the characters of a qualified source type id. */
export const MAX_SOURCE_TYPE_ID_CHARS = 255;

// =============================================================================
// RESOURCE IDS
// =============================================================================

import {
  ResourceIdSchema,
  defineConfigRegistry,
  registryConfig,
} from "@checkstack/common";

/**
 * Optional owning team for a create call. A team member with a create-capability
 * grant passes the team that should own the new object; omit it when the caller
 * holds the global manage rule and the object needs no owning team.
 */
export const OwningTeamIdSchema = ResourceIdSchema.optional().describe(
  "Id of the team that will own the new object. Required for a team-scoped creator; find your teams with the list my managing teams tool.",
);

/** Id of a telemetry source instance, as returned by `telemetry.listSources`. */
export const SourceIdSchema = ResourceIdSchema.describe(
  "Id of the telemetry source. Find it with the list sources tool.",
);

/** Qualified source type id (`<ownerPluginId>.<typeId>`). */
export const SourceTypeIdSchema = z
  .string()
  .min(1)
  .max(MAX_SOURCE_TYPE_ID_CHARS)
  .describe(
    "Qualified source type id, as listed by the list source types tool.",
  );

// =============================================================================
// BINDINGS
// =============================================================================

/** Route one emitted signal into one owning stream. */
export const SourceBindingSchema = z.object({
  signal: TelemetrySignalSchema,
  /** The target stream's id in the signal-owning plugin (opaque here). */
  streamId: ResourceIdSchema.describe(
    "Id of the target stream in the plugin that owns the signal. Find it with the list bindable streams tool.",
  ),
});
export type SourceBinding = z.infer<typeof SourceBindingSchema>;

/** At most ONE binding per signal: a source routes a signal to one stream. */
export const SourceBindingsSchema = z
  .array(SourceBindingSchema)
  .min(1)
  .max(10)
  .refine(
    (bindings) =>
      new Set(bindings.map((b) => b.signal)).size === bindings.length,
    { message: "At most one binding per signal" },
  );

// =============================================================================
// SOURCE INSTANCE
// =============================================================================

/**
 * A source instance as returned by reads. `config` NEVER contains secret
 * values: fields the source type marks `x-secret` read back OMITTED, and
 * `storedSecretFields` lists which of them currently hold a stored value so
 * an editor can render "keep existing" semantics (DynamicForm's
 * `keepExistingSecretFields`).
 */
export const TelemetrySourceSchema = z.object({
  id: z.string(),
  /** Qualified source type id: `${ownerPluginId}.${typeId}`. */
  sourceTypeId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  config: z.record(z.string(), z.unknown()),
  /** Config keys that are secret AND currently have a stored value. */
  storedSecretFields: z.array(z.string()),
  bindings: z.array(SourceBindingSchema),
  /**
   * Read-only: display names for the bound streams, keyed by signal (one
   * binding per signal). Null when the stream no longer resolves (deleted) or
   * its sink is not installed. Resolved by the sinks in one batched lookup.
   */
  bindingStreamNames: z.partialRecord(
    TelemetrySignalSchema,
    z.string().nullable(),
  ),
  enabled: z.boolean(),
  /**
   * Pull interval override. Null falls back to the type's default; values are
   * clamped to the type's `minIntervalSeconds` server-side. Ignored for
   * webhook-only types.
   */
  intervalSeconds: z.number().int().positive().nullable(),
  /** When set, a pull source executes on this satellite instead of core. */
  satelliteId: z.string().nullable(),
  /** Operational health: last pull/webhook activity and failure streak. */
  lastRunAt: z.date().nullable(),
  lastError: z.string().nullable(),
  consecutiveFailures: z.number().int().min(0),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type TelemetrySource = z.infer<typeof TelemetrySourceSchema>;

/**
 * The telemetry source types, whose config a contract carries opaquely.
 * telemetry-backend validates it for the AI dry run.
 */
export const telemetrySourceTypeRegistry = defineConfigRegistry({
  id: "telemetry.source-types",
  label: "Telemetry source type",
});

export const CreateTelemetrySourceSchema = z.object({
  sourceTypeId: SourceTypeIdSchema,
  name: z
    .string()
    .min(1)
    .max(MAX_SOURCE_NAME_CHARS)
    .describe("Display name of the source."),
  description: z
    .string()
    .max(MAX_SOURCE_DESCRIPTION_CHARS)
    .optional()
    .describe("Optional free-text description."),
  config: registryConfig({
    registry: telemetrySourceTypeRegistry,
    typeField: "sourceTypeId",
  }).describe(
    "Type-specific configuration; its shape is the configSchema of the source type (from the list source types tool).",
  ),
  bindings: SourceBindingsSchema.describe(
    "Where the source delivers its data: at most one target stream per signal.",
  ),
  enabled: z
    .boolean()
    .default(true)
    .describe("Whether the source ingests data. Defaults to true."),
  intervalSeconds: z
    .number()
    .int()
    .min(1)
    .max(MAX_SOURCE_INTERVAL_SECONDS)
    .optional()
    .describe(
      "Pull interval in seconds. Omit to use the source type's default; clamped to the type's minimum. Ignored for webhook, push and listener types.",
    ),
  satelliteId: ResourceIdSchema.optional().describe(
    "Run a pull source on this satellite (edge execution) instead of core. Only for types that support satellites.",
  ),
});
export type CreateTelemetrySource = z.infer<typeof CreateTelemetrySourceSchema>;

/**
 * Update payload. `config`, when present, REPLACES the stored config except
 * that an OMITTED `x-secret` key keeps its stored value (matching the
 * DynamicForm edit convention); the platform-standard `SECRET_CLEAR_SENTINEL`
 * (from `@checkstack/common`) as the value clears an optional secret.
 * `sourceTypeId` is immutable - delete and recreate to change the type.
 */
export const UpdateTelemetrySourceSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(MAX_SOURCE_NAME_CHARS)
    .optional()
    .describe("New display name."),
  description: z
    .string()
    .max(MAX_SOURCE_DESCRIPTION_CHARS)
    .nullable()
    .optional()
    .describe("New description; null clears it."),
  // Paths are from the procedure input root (`{ id, body }`).
  config: registryConfig({
    registry: telemetrySourceTypeRegistry,
    objectIdField: "id",
    secretsKept: true,
  })
    .optional()
    .describe(
      "Replacement configuration. An omitted secret key keeps its stored value.",
    ),
  bindings: SourceBindingsSchema.optional().describe(
    "Replacement bindings: at most one target stream per signal.",
  ),
  enabled: z.boolean().optional().describe("Enable or disable ingestion."),
  intervalSeconds: z
    .number()
    .int()
    .min(1)
    .max(MAX_SOURCE_INTERVAL_SECONDS)
    .nullable()
    .optional()
    .describe("New pull interval in seconds; null restores the type default."),
  satelliteId: ResourceIdSchema.nullable()
    .optional()
    .describe("Move a pull source to this satellite; null runs it in core."),
});
export type UpdateTelemetrySource = z.infer<typeof UpdateTelemetrySourceSchema>;

// =============================================================================
// SOURCE TYPE DESCRIPTOR (frontend catalog / editor)
// =============================================================================

/**
 * How a source type collects telemetry. A type may support several modes.
 * "derive" consumes one signal's already-ingested records from a configured
 * input stream and emits ANOTHER signal (log-to-metric, log-to-trace);
 * "listener" is a long-lived socket (syslog-style) started on EVERY pod for
 * each enabled instance; the platform owns the lifecycle (start on boot /
 * enable, stop on disable / delete, restart on config change).
 */
export const SOURCE_MODES = [
  "pull",
  "webhook",
  "listener",
  "derive",
  "push",
] as const;
export const SourceModeSchema = z.enum(SOURCE_MODES);
export type SourceMode = z.infer<typeof SourceModeSchema>;

/**
 * One inbound endpoint a PUSH source type's owning plugin serves. Paths are
 * plugin-owned (per-signal endpoints stay separate by design); the descriptor
 * only tells the UI what to show in setup snippets.
 */
export const PushEndpointDescriptorSchema = z.object({
  /** Wire family of the endpoint (drives the snippet the UI renders). */
  kind: z.enum(["otlp", "native"]),
  /** Host-relative path, e.g. `/api/metricstream/v1/metrics`. */
  path: z.string(),
  /** Short human label, e.g. "OTLP metrics". */
  label: z.string(),
});
export type PushEndpointDescriptor = z.infer<
  typeof PushEndpointDescriptorSchema
>;

/**
 * A contributed source type as listed to the frontend. `configSchema` is the
 * serialized JSON Schema of the type's zod config schema (via backend-api's
 * `toJsonSchema`), carrying `x-secret` and options-resolver metadata so
 * DynamicForm renders it directly.
 */
export const SourceTypeDescriptorSchema = z.object({
  /** Qualified id: `${ownerPluginId}.${typeId}`. */
  id: z.string(),
  ownerPluginId: z.string(),
  displayName: z.string(),
  description: z.string(),
  /** Lucide icon name rendered in the source catalog grid. */
  icon: z.string().optional(),
  /** Signals this type can emit; an instance binds a non-empty subset. */
  signals: z.array(TelemetrySignalSchema).min(1),
  modes: z.array(SourceModeSchema).min(1),
  /** Serialized JSON Schema for the instance config form. */
  configSchema: z.record(z.string(), z.unknown()),
  /** Pull interval bounds; present when `modes` includes "pull". */
  pull: z
    .object({
      defaultIntervalSeconds: z.number().int().positive(),
      minIntervalSeconds: z.number().int().positive(),
    })
    .optional(),
  /** Inbound endpoints; present when `modes` includes "push". */
  push: z
    .object({
      endpoints: z.array(PushEndpointDescriptorSchema).min(1),
    })
    .optional(),
  /** Whether a pull instance may be bound to a satellite for edge execution. */
  supportsSatellite: z.boolean(),
});
export type SourceTypeDescriptor = z.infer<typeof SourceTypeDescriptorSchema>;

// =============================================================================
// BINDABLE STREAMS (binding editor picker)
// =============================================================================

/** A stream the caller may bind (resolved + filtered by the owning sink). */
export const BindableStreamSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type BindableStream = z.infer<typeof BindableStreamSchema>;

// =============================================================================
// WEBHOOK INFO
// =============================================================================

/**
 * Per-instance webhook endpoint info. The secret is shown ONCE at create /
 * rotate; only its hash is stored.
 */
export const WebhookInfoSchema = z.object({
  /** Host-relative path of the instance's webhook endpoint. */
  path: z.string(),
  /** The full webhook secret. Displayed once; never retrievable again. */
  secret: z.string(),
});
export type WebhookInfo = z.infer<typeof WebhookInfoSchema>;

// =============================================================================
// PUSH TOKEN INFO
// =============================================================================

/**
 * Per-instance push-token info for a PUSH source instance. The token is shown
 * ONCE at create / rotate; only its hash is stored. `endpoints` echoes the
 * type's inbound endpoints so the reveal panel can render ready-to-paste
 * shipper snippets.
 */
export const PushInfoSchema = z.object({
  /** The full bearer token. Displayed once; never retrievable again. */
  token: z.string(),
  endpoints: z.array(PushEndpointDescriptorSchema).min(1),
});
export type PushInfo = z.infer<typeof PushInfoSchema>;

// =============================================================================
// CONFIG TEST (editor "Test connection")
// =============================================================================

export const TestSourceConfigSchema = z.object({
  sourceTypeId: SourceTypeIdSchema,
  config: z.record(z.string(), z.unknown()),
  /**
   * When testing an EXISTING source whose secrets read back omitted, pass the
   * source id so stored secret values fill the omitted keys. On the split
   * contract this is required by {@link TestExistingSourceSchema} and enforced
   * by the `idParam` instanceAccess mode; on this shared shape it stays optional
   * because the SERVICE (`runConfigTest`) accepts both the inline and the
   * secret-reuse cases.
   */
  sourceId: ResourceIdSchema.optional(),
});
export type TestSourceConfig = z.infer<typeof TestSourceConfigSchema>;

/**
 * Inline "test connection" input: a fresh-editor dry run with NO stored secrets
 * to reuse. `testSourceConfig` uses this; authorized `type-scoped` (any source
 * manager may run it before an instance exists).
 */
export const TestSourceConfigInlineSchema = z.object({
  sourceTypeId: SourceTypeIdSchema,
  config: z
    .record(z.string(), z.unknown())
    .describe("The candidate configuration to test (the source type's configSchema)."),
});
export type TestSourceConfigInline = z.infer<typeof TestSourceConfigInlineSchema>;

/**
 * Secret-reuse "test connection" input: dry-runs an EXISTING source, filling
 * omitted secret keys from its stored values. `testExistingSource` uses this;
 * `sourceId` is REQUIRED and authorized by the `idParam` instanceAccess mode
 * (MANAGE on that source), so the handler never re-checks the grant.
 */
export const TestExistingSourceSchema = TestSourceConfigInlineSchema.extend({
  sourceId: ResourceIdSchema.describe(
    "Id of the existing source whose stored secrets fill omitted secret keys. Find it with the list sources tool.",
  ),
});
export type TestExistingSource = z.infer<typeof TestExistingSourceSchema>;

export const TestSourceConfigResultSchema = z.object({
  /** False when the type has no pull seam (webhook/listener types). */
  supported: z.boolean(),
  ok: z.boolean(),
  message: z.string().optional(),
  /** Records the dry-run produced, per signal (nothing is persisted). */
  recordCounts: z.record(TelemetrySignalSchema, z.number()).optional(),
});
export type TestSourceConfigResult = z.infer<
  typeof TestSourceConfigResultSchema
>;
