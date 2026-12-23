import { pluginMetadata } from "@checkstack/telemetry-common";
import { createServiceRef } from "@checkstack/backend-api";
import type { TelemetrySignal } from "@checkstack/telemetry-common";
import type { PushTokenVerifier } from "./push-token-lookup";

/**
 * The narrow source-lifecycle surface a SIGNAL-OWNING plugin consumes (via
 * `telemetrySourceLifecycleRef`) to keep source bindings coherent when it
 * deletes a stream. Dependency direction is preserved: the stream plugin
 * imports the platform and calls IN; the platform never imports a stream plugin.
 */
export interface TelemetrySourceLifecycle {
  /**
   * React to a stream being deleted in the owning plugin: every source bound to
   * `{ signal, streamId }` has that binding stripped. A source left with NO
   * bindings is fully deleted (secret cleanup, unschedule, reconcile broadcast,
   * push-token "revoked"); a source that keeps other bindings is persisted with
   * the reduced set and its cached push verdict is evicted ("revoked"), since
   * the removed binding may be embedded in a warm pod's cached verdict.
   *
   * Idempotent and best-effort-safe: a `streamId` matching no source is a no-op,
   * and it is safe to call AFTER the stream row itself is already gone (the
   * platform only touches its own `telemetry_sources` rows).
   */
  handleStreamDeleted(input: {
    signal: TelemetrySignal;
    streamId: string;
  }): Promise<void>;
}

/**
 * Cross-plugin push-token verifier. An endpoint-owning plugin (any push source
 * type's owner - the built-in stream plugins are ordinary consumers) injects
 * this to authenticate presented bearer tokens: build an ingest-token lookup
 * with `createPushTokenLookup({ verifier, sourceTypeId, signal })`, feed it to
 * `createIngestAuthenticator`, and call `verifier.recordPushSeen(sourceId)`
 * after a successful delivery. Backend-only - never exposed to a browser.
 */
export const telemetryPushTokenVerifierRef =
  createServiceRef<PushTokenVerifier>({ plugin: pluginMetadata, id: "pushTokenVerifier" });

/**
 * Cross-plugin source-lifecycle service. A SIGNAL-OWNING plugin (logstream,
 * metricstream, tracestream) injects this and calls `handleStreamDeleted` when
 * it deletes one of its streams, so the platform cascades: sources left with no
 * bindings are fully deleted (secrets, schedule, push-token revoke) and sources
 * that keep other bindings drop the deleted one and evict their push verdict.
 * Idempotent and safe to call after the stream row is already gone. Backend-only.
 */
export const telemetrySourceLifecycleRef =
  createServiceRef<TelemetrySourceLifecycle>({ plugin: pluginMetadata, id: "sourceLifecycle" });
