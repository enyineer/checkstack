/**
 * Push-token verification: the READ side of the platform's PUSH source mode.
 *
 * A PUSH source type's OWNING PLUGIN serves an inbound endpoint (OTLP, a native
 * ingest route) and shippers authenticate with a per-instance bearer token the
 * PLATFORM mints (see `service.ts`'s create / `rotatePushToken`). Only the
 * token's sha256 hash is stored (`telemetry_sources.push_token_hash`, indexed);
 * the raw token is shown once. This module lets any endpoint owner turn a
 * presented token into an authorization verdict WITHOUT depending on the
 * platform's schema: it exposes
 *
 *   1. {@link PushTokenVerifier} - a service (resolved cross-plugin through
 *      `telemetryPushTokenVerifierRef`) doing the single indexed hash lookup and
 *      a throttled activity stamp; and
 *   2. {@link createPushTokenLookup} - the PUBLIC adapter that wraps the verifier
 *      into the `@checkstack/ingest-utils` {@link IngestTokenLookup} shape, so an
 *      endpoint owner can build a normal {@link IngestAuthenticator} over push
 *      tokens exactly as it already does over its own native source tokens.
 *
 * Tokens are SCOPED to their source TYPE: a token minted for one push type never
 * verifies for another (the lookup rejects a hash whose row is a different
 * `sourceTypeId`). This keeps the built-in stream plugins ordinary consumers of
 * the same seam a third-party push type uses.
 */

import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { PushTokenVerifier } from "@checkstack/telemetry-backend-api";
import * as schema from "./schema";
import { telemetrySources } from "./schema";

type Db = SafeDatabase<typeof schema>;

/**
 * Only stamp a push instance's `lastRunAt` at most this often per source per pod.
 * Pushes arrive continuously, so stamping on every delivery would amplify writes
 * with no operational signal; mirrors the derive dispatcher's success throttle.
 */
export const PUSH_SEEN_STAMP_THROTTLE_MS = 60_000;

export function createPushTokenVerifier({
  db,
  logger,
  now = () => new Date(),
}: {
  db: Db;
  logger: Logger;
  now?: () => Date;
}): PushTokenVerifier {
  /** Last time this pod stamped a `lastRunAt` for a source (write throttle). */
  const lastSeenStampMs = new Map<string, number>();

  return {
    async lookupPushToken({ sourceTypeId, tokenHash }) {
      if (tokenHash.length === 0) return null;
      const [row] = await db
        .select({
          id: telemetrySources.id,
          sourceTypeId: telemetrySources.sourceTypeId,
          bindings: telemetrySources.bindings,
          enabled: telemetrySources.enabled,
        })
        .from(telemetrySources)
        .where(eq(telemetrySources.pushTokenHash, tokenHash))
        .limit(1);
      if (!row) return null;
      // Type scoping: a token minted for one push type never verifies for
      // another. A hash collision across types is cryptographically negligible;
      // this guard makes the SCOPE explicit and cheap.
      if (row.sourceTypeId !== sourceTypeId) return null;
      return {
        sourceId: row.id,
        bindings: row.bindings,
        enabled: row.enabled,
        revoked: !row.enabled,
      };
    },

    async recordPushSeen(sourceId) {
      const nowMs = now().getTime();
      const lastMs = lastSeenStampMs.get(sourceId) ?? 0;
      if (nowMs - lastMs < PUSH_SEEN_STAMP_THROTTLE_MS) return;
      lastSeenStampMs.set(sourceId, nowMs);
      try {
        const at = now();
        await db
          .update(telemetrySources)
          .set({ lastRunAt: at, updatedAt: at })
          .where(eq(telemetrySources.id, sourceId));
      } catch (error) {
        logger.debug(
          `telemetry push: recordPushSeen failed for ${sourceId}: ${String(error)}`,
        );
      }
    },
  };
}

