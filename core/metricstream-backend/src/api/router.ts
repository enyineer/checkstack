import {
  readScopeOf,
  resolveCallerReadScope,
  implementContract,
} from "@checkstack/backend-api";
import {
  metricstreamAccess,
  metricstreamContract,
} from "@checkstack/metricstream-common";
import { ORPCError } from "@orpc/server";
import {
  callerHasGlobalRule,
  findUnattachableSystems,
} from "@checkstack/catalog-common";
import {
  authorizeStreamScope,
  MAX_COUNTED_STREAMS,
  scopeResult,
} from "@checkstack/telemetry-common";
import type { MetricstreamService } from "./service";
import type { SystemLinksReadableAuthorizer } from "./system-links-auth";

/**
 * The metricstream oRPC router. Deliberately thin: every handler passes straight
 * through to {@link MetricstreamService}. Auth + RLAC (listFilter / idParam /
 * create / type-scoped) are enforced by `autoAuthMiddleware` from the contract's
 * `instanceAccess`, so handlers never re-check grants (see `.claude/rules/rlac.md`).
 *
 * The ONE thing instanceAccess cannot express is the system-links "cannot expose
 * what you cannot see" gate: the stream `manage` gate does not prove the caller
 * may READ the systems being linked. `assertLinkedSystemsReadable` closes that.
 */
export function createMetricstreamRouter({
  service,
  assertLinkedSystemsReadable,
}: {
  service: MetricstreamService;
  /**
   * The system-links "cannot expose what you cannot see" gate. instanceAccess
   * cannot express it: the stream `manage` gate does not prove the caller can
   * READ the systems being linked. Injected so tests substitute a deterministic
   * authorizer (no HTTP re-entry).
   */
  assertLinkedSystemsReadable: SystemLinksReadableAuthorizer;
}) {
  const os = implementContract(metricstreamContract);

  return os.router({
    // ── Stream CRUD ─────────────────────────────────────────────────────
    createStream: os.createStream.handler(async ({ input, context }) => {
      // `teamId` is consumed by the create-mode middleware (owning-team grant)
      // and must NOT reach the insert - the `metric_streams` table has no such
      // column.
      const { teamId: _teamId, ...rest } = input;
      // The service records the `core.resource.created` event in the SAME
      // transaction as the insert.
      return service.createStream(rest, { emitHook: context.emitHook });
    }),

    updateStream: os.updateStream.handler(async ({ input, context }) => {
      return service.updateStream(
        { id: input.id, body: input.body },
        { emitHook: context.emitHook },
      );
    }),

    deleteStream: os.deleteStream.handler(async ({ input, context }) => {
      await service.deleteStream(
        { id: input.id },
        { emitHook: context.emitHook },
      );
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
          rule: metricstreamAccess.read,
        }),
      }),
    ),

    // ── Autocomplete + viewer reads ─────────────────────────────────────
    listMetricNames: os.listMetricNames.handler(async ({ input }) =>
      service.listMetricNames(input),
    ),

    // Multi-stream read (Signals explorer). Handler-enforced:
    // `authorizeStreamScope` narrows the requested scope to the caller's
    // readable streams (pure decision + behavioral tests in telemetry-common
    // `multi-stream.test.ts` and `router.rlac.test.ts`) BEFORE the query.
    listMetricNamesAcrossStreams: os.listMetricNamesAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, ...query } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
        });
        const names = await service.listMetricNamesInStreams({
          ...query,
          streamIds: scope.streamIds,
        });
        return { ...scopeResult(scope), names };
      },
    ),

    countSeriesAcrossStreams: os.countSeriesAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, from, to } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
          max: MAX_COUNTED_STREAMS,
        });
        const counts = await service.countSeriesInStreams({
          streamIds: scope.streamIds,
          from,
          to,
        });
        return { ...scopeResult(scope), ...counts };
      },
    ),

    countMetricsAcrossStreams: os.countMetricsAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, from, to } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
          max: MAX_COUNTED_STREAMS,
        });
        const counts = await service.countMetricsInStreams({
          streamIds: scope.streamIds,
          from,
          to,
        });
        return { ...scopeResult(scope), ...counts };
      },
    ),

    listLabelKeys: os.listLabelKeys.handler(async ({ input }) =>
      service.listLabelKeys(input),
    ),

    listLabelValues: os.listLabelValues.handler(async ({ input }) =>
      service.listLabelValues(input),
    ),

    listMetricSeries: os.listMetricSeries.handler(async ({ input }) =>
      service.listMetricSeries(input),
    ),

    getMetricBuckets: os.getMetricBuckets.handler(async ({ input }) =>
      service.getMetricBuckets(input),
    ),

    getMetricBucketsByLabel: os.getMetricBucketsByLabel.handler(async ({ input }) =>
      service.getMetricBucketsByLabel(input),
    ),

    listImportantEvents: os.listImportantEvents.handler(async ({ input }) =>
      service.listImportantEvents(input),
    ),

    getStreamOverview: os.getStreamOverview.handler(async ({ input }) =>
      service.getStreamOverview({ streamId: input.streamId }),
    ),

    // ── System links (explicit stream -> catalog-system mapping) ────────
    listSystemLinks: os.listSystemLinks.handler(async ({ input }) =>
      service.listSystemLinks({ streamId: input.streamId }),
    ),

    setSystemLinks: os.setSystemLinks.handler(async ({ input, context }) => {
      // The service checks existence FIRST, diffs the requested set against the
      // persisted one, and gates ONLY the NEWLY ADDED systems via this callback
      // (re-enters catalog AS the caller). The stream `manage` gate the
      // middleware enforced only proves the caller may manage the stream, not
      // that they may SEE the systems - so a manager can never EXPOSE a system
      // they cannot read, but is never dead-locked by a link someone else added.
      // The service records the `updated` event (only for a real change) in the
      // SAME transaction as the link replacement.
      await service.setSystemLinks(
        {
          streamId: input.streamId,
          systemIds: input.systemIds,
          assertAddedReadable: async (addedSystemIds) => {
            await assertLinkedSystemsReadable({
              addedSystemIds,
              requestHeaders: context.requestHeaders,
            });
            // A stream inherits access through EVERY system it links (changing it
            // needs the Editor role on all of them), so a caller without the
            // global stream manage rule may only ADD systems they can manage -
            // otherwise they would lock themselves out of the stream they edit.
            const unmanageable = await findUnattachableSystems({
              user: context.user,
              auth: context.auth,
              previousSystemIds: [],
              nextSystemIds: addedSystemIds,
              hasGlobalOverride: callerHasGlobalRule({
                user: context.user,
                qualifiedRuleId: metricstreamAccess.manage.qualifiedId,
              }),
            });
            if (unmanageable.length > 0) {
              throw new ORPCError("FORBIDDEN", {
                message: `You need the Editor role on every system you link. Not manageable: ${unmanageable.join(", ")}.`,
              });
            }
          },
        },
        { emitHook: context.emitHook },
      );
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
  });
}
