import { z } from "zod";
import {
  createOwnedRegistry,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import {
  assertQualifiedBy,
  resolveText,
  type PluginMetadata,
  toJsonSchema,
} from "@checkstack/common";
import type {
  SourceTypeDescriptor,
  TelemetrySignal,
} from "@checkstack/telemetry-common";
import type {
  TelemetrySinkContribution,
  TelemetrySourceTypeDefinition,
} from "@checkstack/telemetry-backend-api";
import { assertConfigSecretFieldsValid } from "./secrets";

/**
 * The telemetry platform's two extension points.
 *
 * - SINKS: the plugin that owns a signal's streams (logstream, metricstream,
 *   tracestream) contributes ONE sink per signal. A sink adapts normalized
 *   records into the plugin's own ingest pipeline and owns the authorization
 *   question "may this caller bind stream X?" - the platform never learns what
 *   a stream is.
 * - SOURCE TYPES: any plugin contributes a way telemetry enters the platform
 *   (a poller, a vendor webhook). Instances of a type are configured by users
 *   (see `schema.ts` / `service.ts`) and routed to bound streams through the
 *   sinks.
 *
 * Dependency direction: the platform imports NO stream plugin; both sides
 * import the platform (see `.claude/rules/dependencies.md`).
 */

export interface TelemetrySinkRegistry {
  register(
    contribution: TelemetrySinkContribution,
    pluginMetadata: PluginMetadata,
  ): void;
  get(signal: TelemetrySignal): RegisteredTelemetrySink | undefined;
  list(): RegisteredTelemetrySink[];
}

export interface RegisteredTelemetrySink extends TelemetrySinkContribution {
  ownerPluginId: string;
}

export function createTelemetrySinkRegistry(): TelemetrySinkRegistry {
  // One sink per signal. The signal (`logs`, `metrics`, `traces`) is a closed,
  // platform-owned vocabulary persisted unqualified on every stream binding,
  // hence "global" (accepted: not a plugin-contributed id, the vocabulary is
  // owned by telemetry-common). A second sink for a signal throws naming both plugins; an
  // uninstalled plugin's sink leaves with it.
  const sinks = createOwnedRegistry<RegisteredTelemetrySink>({
    name: "telemetry.sink",
    idMode: "global", notNamespaced: "a sink is keyed by its signal, a word of the platform's vocabulary",
    idOf: (sink) => sink.signal,
  });
  return {
    register(contribution, pluginMetadata) {
      // A sink's stream resource type is the qualified type of the OWNER's
      // own streams; a sink cannot claim another plugin's grants.
      assertQualifiedBy({
        id: contribution.streamResourceType,
        pluginId: pluginMetadata.pluginId,
        kind: `telemetry sink "${contribution.signal}" streamResourceType`,
      });
      sinks.register({
        owner: pluginMetadata,
        definition: { ...contribution, ownerPluginId: pluginMetadata.pluginId },
      });
    },
    get(signal) {
      return sinks.get(signal);
    },
    list() {
      return sinks.list();
    },
  };
}

/**
 * Registration-time validator for a {@link WebhookSignatureDescriptor}. Kept as
 * a zod schema so a JS caller (or a malformed contribution) fails at boot with a
 * clear reason rather than silently mis-verifying at run time. The versioned
 * base-string mode additionally REQUIRES `timestampHeader`, `toleranceSeconds`
 * and `prefix` (the prefix doubles as the signed `version`).
 */
const webhookSignatureDescriptorSchema = z
  .object({
    algorithm: z.enum(["hmac-sha256", "hmac-sha1"]),
    header: z.string().min(1),
    encoding: z.enum(["hex", "base64"]),
    prefix: z.string().min(1).optional(),
    basestring: z.enum(["body", "versioned-timestamp-body"]),
    timestampHeader: z.string().min(1).optional(),
    toleranceSeconds: z.number().int().positive().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.basestring !== "versioned-timestamp-body") return;
    if (!value.timestampHeader) {
      ctx.addIssue({
        code: "custom",
        message: "versioned-timestamp-body requires a timestampHeader",
      });
    }
    if (value.toleranceSeconds === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "versioned-timestamp-body requires a toleranceSeconds",
      });
    }
    if (!value.prefix) {
      ctx.addIssue({
        code: "custom",
        message: "versioned-timestamp-body requires a prefix (the signed version)",
      });
    }
  });

export interface RegisteredTelemetrySourceType
  extends TelemetrySourceTypeDefinition {
  /** `${ownerPluginId}.${id}`. */
  qualifiedId: string;
  ownerPluginId: string;
}

/**
 * Registry of source types. Registration validates the contribution shape so
 * a broken contribution fails at boot, not on first use.
 */
export interface TelemetrySourceRegistry {
  register(
    def: TelemetrySourceTypeDefinition,
    pluginMetadata: PluginMetadata,
  ): void;
  get(qualifiedId: string): RegisteredTelemetrySourceType | undefined;
  list(): RegisteredTelemetrySourceType[];
  /**
   * Called after an uninstalled plugin's source type left the registry, so the
   * platform can drop what it derived from it (running listeners, the derive
   * dispatcher's cached instance lists).
   */
  onRemoved(listener: (args: { sourceTypeId: string }) => void): void;
}

export function createTelemetrySourceRegistry(): TelemetrySourceRegistry {
  const removedListeners: Array<(args: { sourceTypeId: string }) => void> = [];
  // Ids are `<pluginId>.<localId>` ("prefix"). A duplicate throws naming both
  // plugins; an uninstalled plugin's types leave with it.
  const sources = createOwnedRegistry<RegisteredTelemetrySourceType>({
    name: "telemetry.sourceType",
    idMode: "prefix",
    onRemoved: ({ id }) => {
      for (const listener of removedListeners) listener({ sourceTypeId: id });
    },
  });
  return {
    onRemoved(listener) {
      removedListeners.push(listener);
    },
    register(def, pluginMetadata) {
      const qualifiedId = `${pluginMetadata.pluginId}.${def.id}`;
      if (def.signals.length === 0) {
        throw new Error(
          `telemetry: source type "${qualifiedId}" declares no signals`,
        );
      }
      if (
        !def.pull &&
        !def.webhook &&
        !def.listener &&
        !def.derive &&
        !def.push
      ) {
        throw new Error(
          `telemetry: source type "${qualifiedId}" implements none of pull, webhook, listener, derive or push`,
        );
      }
      if (def.push) {
        if (def.push.tokenPrefix.length === 0) {
          throw new Error(
            `telemetry: source type "${qualifiedId}" declares a push seam with an empty tokenPrefix`,
          );
        }
        if (def.push.endpoints.length === 0) {
          throw new Error(
            `telemetry: source type "${qualifiedId}" declares a push seam with no endpoints`,
          );
        }
      }
      if (def.pull) {
        const { defaultIntervalSeconds, minIntervalSeconds } = def.pull;
        if (
          !Number.isInteger(minIntervalSeconds) ||
          minIntervalSeconds < 1 ||
          !Number.isInteger(defaultIntervalSeconds) ||
          defaultIntervalSeconds < minIntervalSeconds
        ) {
          throw new Error(
            `telemetry: source type "${qualifiedId}" has invalid pull intervals ` +
              `(min ${minIntervalSeconds}, default ${defaultIntervalSeconds})`,
          );
        }
      }
      if (def.supportsSatellite && !def.pull) {
        throw new Error(
          `telemetry: source type "${qualifiedId}" declares supportsSatellite without a pull seam`,
        );
      }
      if (def.webhook?.signature && def.webhook.verify) {
        throw new Error(
          `telemetry: source type "${qualifiedId}" declares both webhook.signature and webhook.verify; pick one`,
        );
      }
      if (def.webhook?.signature) {
        const result = webhookSignatureDescriptorSchema.safeParse(
          def.webhook.signature,
        );
        if (!result.success) {
          throw new Error(
            `telemetry: source type "${qualifiedId}" has an invalid webhook.signature: ` +
              result.error.issues.map((i) => i.message).join("; "),
          );
        }
      }
      // HARD guard: every x-secret config field must be a top-level string that
      // accepts the internal-secret marker (so the persisted marker round-trips).
      assertConfigSecretFieldsValid({
        schema: def.config.schema,
        label: `${qualifiedId}`,
      });
      enforceConfigBounds({
        label: `telemetry-source:${qualifiedId}`,
        schema: def.config.schema,
      });
      sources.register({
        owner: pluginMetadata,
        definition: {
          ...def,
          qualifiedId,
          ownerPluginId: pluginMetadata.pluginId,
        },
      });
    },
    get(qualifiedId) {
      return sources.get(qualifiedId);
    },
    list() {
      return sources.list();
    },
  };
}
// =============================================================================
// DESCRIPTOR DERIVATION (backend definition -> frontend catalog entry)
// =============================================================================

/** Serialize a registered type into the frontend's catalog descriptor. */
export function toSourceTypeDescriptor(
  registered: RegisteredTelemetrySourceType,
): SourceTypeDescriptor {
  const modes: SourceTypeDescriptor["modes"] = [];
  if (registered.pull) modes.push("pull");
  if (registered.webhook) modes.push("webhook");
  if (registered.listener) modes.push("listener");
  if (registered.derive) modes.push("derive");
  if (registered.push) modes.push("push");
  return {
    id: registered.qualifiedId,
    ownerPluginId: registered.ownerPluginId,
    displayName: resolveText(registered.label),
    description: resolveText(registered.description),
    icon: registered.icon,
    signals: registered.signals,
    modes,
    configSchema: toJsonSchema(registered.config.schema),
    pull: registered.pull
      ? {
          defaultIntervalSeconds: registered.pull.defaultIntervalSeconds,
          minIntervalSeconds: registered.pull.minIntervalSeconds,
        }
      : undefined,
    push: registered.push
      ? {
          endpoints: registered.push.endpoints.map((endpoint) => ({
            ...endpoint,
            label: resolveText(endpoint.label),
          })),
        }
      : undefined,
    supportsSatellite: registered.supportsSatellite ?? false,
  };
}
