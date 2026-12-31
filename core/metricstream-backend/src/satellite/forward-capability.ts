/**
 * The "metricstream" satellite capability handler: a satellite receiver accepted
 * push telemetry for one or more streams and FORWARDS it over the channel.
 * Authorized end to end by each stream's `ckms_` source token - core verifies it
 * exactly like the HTTP push endpoint (revocation intact), so a satellite
 * forwarding a batch has no more authority than a direct shipper holding the same
 * token.
 *
 * The payload is an ARRAY of per-token groups (a receiver may forward several
 * streams' telemetry in one batch). A token rejection (unknown / revoked) is
 * TERMINAL, not transient: that group is dropped (its datapoints counted as
 * rejected) so the agent counts the loss instead of resending forever. A
 * successfully-authorized group goes through the SAME {@link MetricIngestSink}
 * the HTTP push + scrape paths use.
 */

import type { z } from "zod";
import { Versioned } from "@checkstack/common";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { IngestAuthenticator } from "@checkstack/ingest-utils";
import {
  MetricstreamForwardBatchSchema,
  METRICSTREAM_TELEMETRY_KIND,
  wireDatapointToNormalized,
} from "@checkstack/metricstream-common";
import type { SatelliteCapabilityHandler } from "@checkstack/satellite-backend-api";
import * as schema from "../schema";
import type { MetricIngestSink } from "../sources/ingest-sink";
import { addInTransitDrops } from "../storage/activity";

type Db = SafeDatabase<typeof schema>;

export function createMetricstreamForwardHandler({
  db,
  sink,
  auth,
  recordPushSeen,
  logger,
  now = () => new Date(),
}: {
  db: Db;
  sink: MetricIngestSink;
  /** ckms_ source-token authenticator (the same one the push endpoints use). */
  auth: IngestAuthenticator;
  /**
   * Fire-and-forget last-seen stamp for a verified push instance (the platform
   * throttles it). Called per verified forwarded group so a stream fed only over
   * the satellite channel still stamps activity. `tokenId` is the source id.
   */
  recordPushSeen?: (tokenId: string) => void;
  logger: Logger;
  now?: () => Date;
}): SatelliteCapabilityHandler<z.infer<typeof MetricstreamForwardBatchSchema>> {
  async function handleTelemetryBatch({
    satelliteId,
    payload,
    droppedByGroup,
  }: {
    satelliteId: string;
    payload: z.infer<typeof MetricstreamForwardBatchSchema>;
    droppedByGroup?: Record<string, number>;
  }): Promise<{ accepted: number; rejected: number; retryable?: boolean }> {
    const observedAt = now();
    // Cache each token's verdict so a token that also appears in droppedByGroup
    // (but not necessarily in the payload) is verified at most once.
    const verdicts = new Map<
      string,
      Awaited<ReturnType<typeof auth.verify>>
    >();
    const verify = async (token: string) => {
      let verdict = verdicts.get(token);
      if (!verdict) {
        verdict = await auth.verify(token);
        verdicts.set(token, verdict);
      }
      return verdict;
    };
    // Check every token before the first datapoint is accepted. A check can
    // throw, the satellite then sends the whole batch again, and groups that
    // were already accepted would be counted twice.
    for (const group of payload) {
      if (group.datapoints.length > 0) await verify(group.streamToken);
    }

    let accepted = 0;
    let rejected = 0;
    for (const group of payload) {
      if (group.datapoints.length === 0) continue;
      const verdict = await verify(group.streamToken);
      if (!verdict.ok) {
        // Terminal: a bad/revoked token will never authorize this group.
        rejected += group.datapoints.length;
        logger.warn(
          `metricstream: satellite ${satelliteId} forwarded a group with a ${verdict.reason} ` +
            `stream token; rejecting ${group.datapoints.length} datapoint(s)`,
        );
        continue;
      }
      // Stamp the verified push instance's last-seen (fire-and-forget; the
      // platform throttles the write). `tokenId` is the source id.
      recordPushSeen?.(verdict.tokenId);
      const outcome = sink.ingest({
        streamId: verdict.resourceId,
        datapoints: group.datapoints.map((d) => wireDatapointToNormalized(d)),
        now: observedAt,
      });
      accepted += outcome.accepted;
      rejected += outcome.rejected + outcome.invalid;
    }

    // Attribute each group's satellite in-transit drops to the EXACT stream that
    // lost data (the group key is the stream token). An unknown/revoked token
    // has no stream to charge, so its loss stays unattributed rather than being
    // smeared across other streams. Best-effort: the batch is accepted by now, so
    // a token that cannot be checked must not make the satellite send it again.
    for (const [streamToken, dropped] of Object.entries(droppedByGroup ?? {})) {
      if (dropped <= 0) continue;
      try {
        const verdict = await verify(streamToken);
        if (!verdict.ok) {
          logger.debug(
            `metricstream: satellite ${satelliteId} reported ${dropped} in-transit ` +
              `drop(s) for an unresolvable stream token; not attributing`,
          );
          continue;
        }
        await recordInTransitDrop(verdict.resourceId, dropped);
      } catch (error) {
        logger.warn(
          `metricstream: could not attribute ${dropped} in-transit drop(s) reported by ` +
            `satellite ${satelliteId} (the batch itself is accepted): ${String(error)}`,
        );
      }
    }
    return { accepted, rejected };
  }

  /**
   * Record one stream's satellite in-transit drops (best-effort: a bookkeeping
   * write must never fail an accepted batch).
   */
  async function recordInTransitDrop(
    streamId: string,
    dropped: number,
  ): Promise<void> {
    try {
      await addInTransitDrops({ runner: db, streamId, dropped });
    } catch (error) {
      logger.warn(
        `metricstream: failed to record in-transit drops for stream ${streamId}: ${String(error)}`,
      );
    }
  }

  return {
    id: METRICSTREAM_TELEMETRY_KIND,
    preVersioningKind: "metricstream",
    payload: new Versioned({ version: 1, schema: MetricstreamForwardBatchSchema }),
    handleTelemetryBatch,
  };
}
