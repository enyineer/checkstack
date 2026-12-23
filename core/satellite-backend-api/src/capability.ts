import { pluginMetadata } from "@checkstack/satellite-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { Text, Versioned } from "@checkstack/common";

/**
 * One capability id the satellite AGENT advertises when it authenticates
 * (`authenticate.capabilities`, e.g. `"log-receivers"`), described by the
 * plugin that serves it. The platform stores the advertised ids as opaque
 * strings; this is how the UI gets a label and an explainer for them without
 * the satellite plugin knowing what any id means. An id nobody describes still
 * renders (as its raw id).
 */
export interface AdvertisedCapability {
  /** The id the agent advertises. Plain (not plugin-qualified): it is spoken by the agent. */
  id: string;
  /** Short badge label. */
  label: Text;
  /** One-line explainer of what advertising it enables. */
  description: Text;
  /** Position among the described capabilities (lower first, default 0). */
  order?: number;
}

/**
 * A domain plugin's contribution to the satellite telemetry/capability channel.
 *
 * the satellite plugin OWNS this contract; the OWNING DOMAIN plugin SUPPLIES the
 * implementation by registering against {@link satelliteCapabilityExtensionPoint}
 * in its own `register()` / `afterPluginsReady()`. This inverts the dependency
 * so satellite-backend never imports a domain plugin (see dependencies.md): it
 * routes generic `telemetry_batch` / `capability_status` envelopes to the
 * handler registered for their `kind`, and pushes `capability_config` built by
 * the handler - all without knowing what any `kind` means.
 *
 * The handler's `id` is that `kind` on the wire, QUALIFIED by the owning plugin
 * (`<pluginId>.<id>`, e.g. `logstream.forward`): the registry verifies the
 * prefix is the registering plugin's id, so a third party can neither squat nor
 * shadow another plugin's kind. The agent tags each batch/status with it and the
 * core routes on it. The payload is opaque to the platform; the handler declares
 * it as one {@link Versioned}, because core and agent are deployed
 * independently.
 */
export interface SatelliteCapabilityHandler<TPayload = unknown> {
  /**
   * The capability this handler owns, qualified by the registering plugin
   * (`logstream.forward`). It is the `kind` on the
   * satellite wire; never persisted.
   */
  id: string;
  /**
   * The unqualified kind agents released before 1.0 speak for this capability
   * (`logstream`). The platform accepts it on inbound messages and uses it for
   * the config it pushes to such an agent, so satellites can be updated after
   * the core, in any order. Leave it out for a capability added in 1.0 or later.
   */
  preVersioningKind?: string;
  /**
   * The agent capability ids this handler serves, with their labels. Optional:
   * a handler whose agent capability needs no badge declares none.
   */
  advertises?: readonly AdvertisedCapability[];
  /**
   * What satellites send this handler (batch, status, secret request): schema,
   * version and migrations. The platform brings a payload an OLDER agent sent
   * to this version and validates it, so the methods below only ever see the
   * current shape; a payload stamped NEWER is refused (terminally) instead of
   * being misread. The version is also stamped on what the handler sends
   * (`capability_config`). Raise it with a migration step when a shape changes.
   * A handler whose messages have different shapes declares a `z.union` of them,
   * or `z.unknown()` and validates each itself.
   */
  payload: Versioned<TPayload>;
  /**
   * Ingest one forwarded telemetry batch. Return the per-item outcome. Set
   * `retryable: true` for a TRANSIENT failure (sink hiccup) so the agent
   * resends; omit or `false` for a terminal rejection (auth-rejected) so the
   * agent drops the batch and counts the loss. A throw is treated as a
   * transient (retryable) failure by the WS handler.
   */
  handleTelemetryBatch?(ctx: {
    satelliteId: string;
    payload: TPayload;
    /**
     * Telemetry the SATELLITE dropped from its bounded in-memory buffer since
     * the last batch of this kind (a disconnect / slow-consumer episode - a
     * distinct failure mode from any core-side drop), keyed BY THE GROUP the loss
     * belongs to. The group key is a DOMAIN string this handler defines and
     * interprets (the per-stream source token for the forward paths, the scrape
     * target id for `metric-scrape`), so the handler can attribute the loss to
     * the exact stream that lost data rather than spreading one aggregate across
     * every stream in the batch. Carried on the `telemetry_batch` envelope and
     * surfaced on the handler's own read model (e.g. a stream's "dropped in
     * transit" counter). Optional: absent when nothing was dropped.
     */
    droppedByGroup?: Record<string, number>;
  }): Promise<{ accepted: number; rejected: number; retryable?: boolean }>;
  /**
   * Build the capability configuration to push to a satellite (e.g. its bound
   * scrape targets). Called after `authenticated` and on every
   * `notifyCapabilityConfigChanged`. Return `null` to push nothing for this
   * satellite. Secrets MUST NOT ride this config - use the JIT secret channel.
   */
  buildCapabilityConfig?(ctx: {
    satelliteId: string;
  }): Promise<unknown | null>;
  /** Handle a fire-and-forget status update from a satellite (no ack). */
  handleCapabilityStatus?(ctx: {
    satelliteId: string;
    payload: TPayload;
  }): Promise<void>;
  /**
   * Resolve a just-in-time secret for a `capability_secret_request` (e.g. a
   * scrape target's bearer token). The GENERIC analogue of the health-check
   * secret path: the handler resolves from ITS OWN durable state and MUST
   * validate that the requested resource is bound to `satelliteId` (binding is
   * the authorization - the satellite names a resource, it does not choose an
   * arbitrary secret). Return `{ payload }` with the resolved secret (opaque
   * here; validated by the agent's consumer for this `kind`, e.g.
   * `{ bearerToken }`) or `{ error }` on a binding/resolution failure. Secrets
   * resolved here MUST NOT be persisted and MUST NOT ride `buildCapabilityConfig`.
   */
  resolveSecret?(ctx: {
    satelliteId: string;
    payload: TPayload;
  }): Promise<{ payload?: unknown; error?: string }>;
}

/**
 * The HANDLE a domain plugin gets from `satelliteCapabilityExtensionPoint`: it
 * contributes a handler and triggers a re-push of a capability's `capability_config`
 * when its underlying data changes. It is bound to the calling plugin and shows
 * nothing of the registry behind it.
 */
export interface SatelliteCapabilityRegistry {
  register<TPayload>(handler: SatelliteCapabilityHandler<TPayload>): void;
  /**
   * Ask the core to rebuild + push the `capability_config` of a capability to the given
   * satellite (or to all connected satellites when `satelliteId` is omitted).
   * Cross-pod: satellite-backend fans this out via a broadcast domain event so
   * whichever pod holds the socket does the push.
   */
  notifyCapabilityConfigChanged(input: {
    capabilityId: string;
    satelliteId?: string;
  }): void;
}

/**
 * Register a satellite capability handler that ingests the telemetry a
 * satellite forwards for one `kind` and builds the config pushed back to it.
 * The satellite plugin implements this extension point; domain plugins register
 * their handlers against it.
 * satellite-backend registers the concrete registry as its implementation in
 * `register()` (buffered), so load order does not matter.
 */
export const satelliteCapabilityExtensionPoint =
  createExtensionPoint<SatelliteCapabilityRegistry>({
    plugin: pluginMetadata,
    id: "capability",
    contributions: { register: { ids: "qualified" }, notifyCapabilityConfigChanged: "call" },
    description:
      "Contribute a satellite capability handler: ingest the telemetry a satellite forwards for one qualified kind and build the config pushed back to it.",
    since: "1.0.0",
  });

