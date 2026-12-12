import { ORPCError } from "@orpc/server";
import {
  readScopeOf,
  resolveCallerReadScope,
  resolveActor,
  implementContract,
} from "@checkstack/backend-api";
import {
  logstreamAccess,
  logstreamContract } from "@checkstack/logstream-common";
import {
  callerHasGlobalRule,
  findUnattachableSystems,
} from "@checkstack/catalog-common";
import {
  authorizeStreamScope,
  MAX_COUNTED_STREAMS,
  scopeResult,
} from "@checkstack/telemetry-common";
import type { LogstreamService } from "./service";
import type { SystemLinkAuthorizer } from "./system-links-auth";
import type { CallerPatternAlertFinder } from "../health/pattern-alerts";

/**
 * The logstream oRPC router. Deliberately thin: every handler passes straight
 * through to {@link LogstreamService}. Auth + RLAC (listFilter / idParam / create /
 * type-scoped) are enforced by `autoAuthMiddleware` from the contract's
 * `instanceAccess`, so handlers never re-check grants (see `.claude/rules/rlac.md`).
 *
 * The ONE thing instanceAccess cannot express is authorizing the caller-supplied
 * `systemIds` on `setSystemLinks`: the stream gate proves the caller may manage
 * their stream, not that they may READ the systems they attach. `authorizeSystemLinks`
 * closes that over the ADDED subset (a stream manager cannot expose a system they
 * cannot see) and is REQUIRED - never optional. See `./system-links-auth.ts`.
 */
export function createLogstreamRouter({
  service,
  authorizeSystemLinks,
  findPatternAlerts,
}: {
  service: LogstreamService;
  authorizeSystemLinks: SystemLinkAuthorizer;
  /** Reads a pattern's existing alerts AS the caller (their health-check access). */
  findPatternAlerts: CallerPatternAlertFinder;
}) {
  const os = implementContract(logstreamContract);

  return os.router({
    // ── Stream CRUD ─────────────────────────────────────────────────────
    createStream: os.createStream.handler(async ({ input }) => {
      // `teamId` is consumed by the create-mode middleware (owning-team grant)
      // and must NOT reach the insert - the `log_streams` table has no such
      // column.
      const { teamId: _teamId, ...rest } = input;
      return service.createStream(rest);
    }),

    updateStream: os.updateStream.handler(async ({ input }) =>
      service.updateStream({ id: input.id, body: input.body }),
    ),

    deleteStream: os.deleteStream.handler(async ({ input }) => {
      await service.deleteStream({ id: input.id });
    }),

    listStreams: os.listStreams.handler(async ({ context }) =>
      service.listStreams({ scope: readScopeOf({ context }) }),
    ),

    listStreamSummaries: os.listStreamSummaries.handler(async ({ context }) =>
      service.listStreamSummaries({ scope: readScopeOf({ context }) }),
    ),

    getStream: os.getStream.handler(async ({ input }) =>
      service.getStream({ id: input.id }),
    ),

    // `type`-gated so a creator-only manager can open the picker, but it
    // lists only the streams the caller can read (team-private ones hidden).
    listStreamsForPicker: os.listStreamsForPicker.handler(async ({ context }) =>
      service.listStreamsForPicker({
        scope: await resolveCallerReadScope({
          context,
          rule: logstreamAccess.read,
        }),
      }),
    ),

    // ── Viewer reads ────────────────────────────────────────────────────
    searchEvents: os.searchEvents.handler(async ({ input }) =>
      service.searchEvents(input),
    ),

    findEventsByTraceId: os.findEventsByTraceId.handler(
      async ({ input, context }) =>
        service.findEventsByTraceId({
          ...input,
          scope: readScopeOf({ context }),
        }),
    ),

    getSeverityBuckets: os.getSeverityBuckets.handler(async ({ input }) =>
      service.getSeverityBuckets(input),
    ),

    getPatternBuckets: os.getPatternBuckets.handler(async ({ input }) =>
      service.getPatternBuckets(input),
    ),

    listPatterns: os.listPatterns.handler(async ({ input }) =>
      service.listPatterns(input),
    ),

    // ── Multi-stream reads (Signals explorer) ───────────────────────────
    // Handler-enforced: `authorizeStreamScope` narrows the requested scope to
    // the caller's readable streams (pure decision + behavioural tests in
    // telemetry-common `multi-stream.test.ts` and `router.rlac.test.ts`)
    // BEFORE anything is queried.
    searchEventsAcrossStreams: os.searchEventsAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, ...query } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
        });
        const page = await service.searchEventsInStreams({
          ...query,
          streamIds: scope.streamIds,
        });
        return { ...scopeResult(scope), ...page };
      },
    ),

    getSeverityBucketsAcrossStreams: os.getSeverityBucketsAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, ...query } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
        });
        const buckets = await service.getSeverityBucketsInStreams({
          ...query,
          streamIds: scope.streamIds,
        });
        return { ...scopeResult(scope), ...buckets };
      },
    ),

    countLogsAcrossStreams: os.countLogsAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, from, to } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
          max: MAX_COUNTED_STREAMS,
        });
        const counts = await service.countLogsInStreams({
          streamIds: scope.streamIds,
          from,
          to,
        });
        return { ...scopeResult(scope), ...counts };
      },
    ),

    listPatternsAcrossStreams: os.listPatternsAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, ...query } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
        });
        const patterns = await service.listPatternsInStreams({
          ...query,
          streamIds: scope.streamIds,
        });
        return { ...scopeResult(scope), patterns };
      },
    ),

    // ── Custom patterns + pattern variables ─────────────────────────────
    createPattern: os.createPattern.handler(async ({ input }) =>
      service.createPattern(input),
    ),

    deletePattern: os.deletePattern.handler(async ({ input }) => {
      await service.deletePattern(input);
    }),

    setPatternHidden: os.setPatternHidden.handler(async ({ input }) =>
      service.setPatternHidden(input),
    ),

    setPatternMuted: os.setPatternMuted.handler(async ({ input, context }) =>
      service.setPatternMuted(input, { actor: resolveActor(context.user) }),
    ),

    testPattern: os.testPattern.handler(async ({ input }) =>
      service.testPattern(input),
    ),

    maskLine: os.maskLine.handler(async ({ input }) => service.maskLine(input)),

    listPatternVariables: os.listPatternVariables.handler(async ({ input }) =>
      service.listPatternVariables(input),
    ),

    listImportantEvents: os.listImportantEvents.handler(async ({ input }) =>
      service.listImportantEvents(input),
    ),

    getStreamOverview: os.getStreamOverview.handler(async ({ input }) =>
      service.getStreamOverview({ streamId: input.streamId }),
    ),

    listPatternAlerts: os.listPatternAlerts.handler(
      async ({ input, context }) => ({
        alerts: await findPatternAlerts({
          streamId: input.streamId,
          patternId: input.patternId,
          requestHeaders: context.requestHeaders,
        }),
      }),
    ),

    // ── System links (explicit stream -> catalog-system mapping) ─────────
    listSystemLinks: os.listSystemLinks.handler(async ({ input }) =>
      service.listSystemLinks({ streamId: input.streamId }),
    ),

    setSystemLinks: os.setSystemLinks.handler(async ({ input, context }) => {
      // Existence-check-first: throws NOT_FOUND for an unknown stream BEFORE any
      // catalog round-trip, and returns the currently-persisted set.
      const { systemIds: persisted } = await service.getSystemLinksForUpdate({
        streamId: input.streamId,
      });
      const requested = [...new Set(input.systemIds)];
      const persistedSet = new Set(persisted);
      // ADDED-ONLY: only NEWLY-added systems are gated for readability. Unlinking
      // (or re-saving a retained system the caller can no longer read) is never
      // blocked, so an unrelated edit is not held hostage by a stale link.
      const added = requested.filter((id) => !persistedSet.has(id));
      if (added.length > 0) {
        // Authorize the added systems AS the caller (a stream manager cannot
        // expose a system they cannot read); propagates FORBIDDEN naming them.
        await authorizeSystemLinks({
          systemIds: added,
          requestHeaders: context.requestHeaders,
        });
      }
      // A stream inherits access through EVERY system it links (changing it
      // needs the Editor role on all of them), so a caller without the global
      // stream manage rule may only ADD systems they can manage - otherwise
      // they would lock themselves out of the stream they are editing.
      const unmanageable = await findUnattachableSystems({
        user: context.user,
        auth: context.auth,
        previousSystemIds: persisted,
        nextSystemIds: requested,
        hasGlobalOverride: callerHasGlobalRule({
          user: context.user,
          qualifiedRuleId: logstreamAccess.manage.qualifiedId,
        }),
      });
      if (unmanageable.length > 0) {
        throw new ORPCError("FORBIDDEN", {
          message: `You need the Editor role on every system you link. Not manageable: ${unmanageable.join(", ")}.`,
        });
      }
      await service.setSystemLinks({
        streamId: input.streamId,
        systemIds: requested,
      });
    }),

    listStreamsForSystem: os.listStreamsForSystem.handler(
      async ({ input, context }) =>
        service.listStreamsForSystem({
          systemId: input.systemId,
          scope: readScopeOf({ context }),
        }),
    ),

    listLinkedStreamStatuses: os.listLinkedStreamStatuses.handler(
      async ({ input, context }) =>
        service.listLinkedStreamStatuses({
          systemIds: input.systemIds,
          scope: readScopeOf({ context }),
        }),
    ),

    listServiceNames: os.listServiceNames.handler(async ({ input }) =>
      service.listServiceNames({ streamId: input.streamId }),
    ),
  });
}
