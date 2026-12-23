import { pluginMetadata } from "@checkstack/satellite-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { Text } from "@checkstack/common";
import type { z } from "zod";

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
 * `kind` is QUALIFIED by the owning plugin (`<pluginId>.<id>`, e.g.
 * `logstream.forward`): the registry verifies the prefix is the registering
 * plugin's id, so a third party can neither squat nor shadow another plugin's
 * kind. The agent tags each batch/status with it and the core routes on it. The
 * `payload` is opaque to the platform; the handler declares its `payloadVersion`
 * and (optionally) the `payloadSchema` the platform validates inbound payloads
 * against, because core and agent are deployed independently.
 */
export interface SatelliteCapabilityHandler {
  /**
   * The capability kind this handler owns, qualified by the registering plugin
   * (`logstream.forward`). Spoken on the satellite wire; never persisted.
   */
  kind: string;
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
   * The newest payload version this handler understands (the version of the
   * shapes it sends in `capability_config` / `capability_secret_response` and
   * accepts in batches, statuses and secret requests). Inbound payloads stamped
   * with a NEWER version are refused (terminally) instead of being misread; an
   * OLDER one is passed through with its version so the handler can migrate it.
   * Bump it, and keep migrating the older shapes, when a payload shape changes.
   */
  payloadVersion: number;
  /**
   * Validates inbound `payload`s (batch, status, secret request) before the
   * handler sees them. Optional: absent means the handler validates itself.
   */
  payloadSchema?: z.ZodType<unknown>;
  /**
   * Ingest one forwarded telemetry batch. Return the per-item outcome. Set
   * `retryable: true` for a TRANSIENT failure (sink hiccup) so the agent
   * resends; omit or `false` for a terminal rejection (auth-rejected) so the
   * agent drops the batch and counts the loss. A throw is treated as a
   * transient (retryable) failure by the WS handler.
   */
  handleTelemetryBatch?(ctx: {
    satelliteId: string;
    /** The version the satellite stamped on `payload` (1 when it sent none). */
    version: number;
    payload: unknown;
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
    /** The version the satellite stamped on `payload` (1 when it sent none). */
    version: number;
    payload: unknown;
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
    /** The version the satellite stamped on `payload` (1 when it sent none). */
    version: number;
    payload: unknown;
  }): Promise<{ payload?: unknown; error?: string }>;
}

/**
 * The HANDLE a domain plugin gets from `satelliteCapabilityExtensionPoint`: it
 * contributes a handler and triggers a re-push of a kind's `capability_config`
 * when its underlying data changes. It is bound to the calling plugin and shows
 * nothing of the registry behind it.
 */
export interface SatelliteCapabilityRegistry {
  register(handler: SatelliteCapabilityHandler): void;
  /**
   * Ask the core to rebuild + push `capability_config` for `kind` to the given
   * satellite (or to all connected satellites when `satelliteId` is omitted).
   * Cross-pod: satellite-backend fans this out via a broadcast domain event so
   * whichever pod holds the socket does the push.
   */
  notifyCapabilityConfigChanged(input: {
    kind: string;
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
    contributions: { register: { ids: "qualified", idAt: "kind" }, notifyCapabilityConfigChanged: "call" },
    description:
      "Contribute a satellite capability handler: ingest the telemetry a satellite forwards for one qualified kind and build the config pushed back to it.",
    since: "1.0.0",
  });

