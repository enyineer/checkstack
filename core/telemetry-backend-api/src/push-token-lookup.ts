import type {
  IngestTokenLookup,
  IngestTokenRow,
} from "@checkstack/ingest-utils";
import type {
  SourceBinding,
  TelemetrySignal,
} from "@checkstack/telemetry-common";

/**
 * Result of resolving a push token by hash. A row that exists but is DISABLED is
 * returned with `revoked: true` (distinguishable from an unknown token, which is
 * `null`) so an endpoint owner can answer 401 "revoked" rather than "unknown".
 */
export interface PushTokenLookupResult {
  sourceId: string;
  /** The instance's bindings; the endpoint resolves the stream for its signal. */
  bindings: SourceBinding[];
  enabled: boolean;
  /** True when the instance is disabled (the token no longer authorizes ingest). */
  revoked: boolean;
}

/**
 * Cross-plugin service (resolved through `telemetryPushTokenVerifierRef`) that
 * endpoint-owning plugins consume to verify presented push tokens and record
 * activity. Prefer {@link createPushTokenLookup} to plug it into an
 * {@link IngestAuthenticator}; call {@link PushTokenVerifier.recordPushSeen}
 * after a successful delivery.
 */
export interface PushTokenVerifier {
  /**
   * Resolve a token hash to its owning instance, or null when no instance of
   * `sourceTypeId` holds that hash. A single indexed query on `push_token_hash`;
   * the resolved row MUST match `sourceTypeId` (type scoping) or this returns
   * null so a token minted for another push type reads as unknown.
   */
  lookupPushToken(input: {
    sourceTypeId: string;
    tokenHash: string;
  }): Promise<PushTokenLookupResult | null>;
  /**
   * Throttled, fire-and-forget `lastRunAt` stamp for a push instance (pod-local
   * throttle, the platform throttle). Best-effort: a write failure
   * is logged and swallowed so it never affects the ingest path.
   */
  recordPushSeen(sourceId: string): Promise<void>;
}

/**
 * Any non-null Date marks a token revoked to {@link IngestAuthenticator}
 * (`revokedAt !== null`); it never reads the value, so this fixed sentinel keeps
 * the adapter clock-free while still yielding a `{ ok: false, reason: "revoked" }`
 * verdict for a disabled instance or a signal the instance does not route.
 */
const REVOKED_AT_SENTINEL = new Date(0);

/**
 * PUBLIC SURFACE for endpoint-owning plugins: build an
 * {@link IngestTokenLookup} over push tokens of one source `sourceTypeId`,
 * resolving the binding for one `signal`. Feed the returned lookup to
 * `createIngestAuthenticator({ lookup, cache, hashToken })` and you get the same
 * cached, negative-cache-protected verification the built-in stream plugins use
 * for their native source tokens.
 *
 * Verdicts:
 * - Unknown hash (no instance, or a token of a DIFFERENT push type) -> null, so
 *   the authenticator answers `{ ok: false, reason: "unknown" }` and caches the
 *   miss.
 * - Instance disabled, OR enabled but WITHOUT a binding for `signal` (the token
 *   is real but does not route this endpoint's signal) -> a row with a non-null
 *   `revokedAt`, so the authenticator answers `{ ok: false, reason: "revoked" }`.
 *   Deliberately NOT null: a real token must not poison the negative cache.
 * - Enabled with a binding for `signal` -> a row whose `resourceId` is the bound
 *   stream id, so the authenticator answers `{ ok: true, resourceId }`.
 *
 * The returned `tokenHash` echoes the queried hash (the lookup already filtered
 * the DB row by it), satisfying the authenticator's defense-in-depth
 * constant-time hash confirm.
 */
export function createPushTokenLookup({
  verifier,
  sourceTypeId,
  signal,
}: {
  verifier: PushTokenVerifier;
  sourceTypeId: string;
  signal: TelemetrySignal;
}): IngestTokenLookup {
  return async (tokenHash) => {
    const result = await verifier.lookupPushToken({ sourceTypeId, tokenHash });
    if (!result) return null;
    const binding = result.bindings.find((b) => b.signal === signal);
    const revoked = result.revoked || !binding;
    const row: IngestTokenRow = {
      tokenId: result.sourceId,
      // Unused when revoked (the authenticator returns before reading it); the
      // bound stream id otherwise.
      resourceId: binding?.streamId ?? "",
      tokenHash,
      revokedAt: revoked ? REVOKED_AT_SENTINEL : null,
    };
    return row;
  };
}
