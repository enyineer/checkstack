import { ORPCError } from "@orpc/server";
import {
  readScopeOf,
  resolveCallerReadScope,
  implementContract,
} from "@checkstack/backend-api";
import {
  tracestreamAccess,
  tracestreamContract,
} from "@checkstack/tracestream-common";
import {
  callerHasGlobalRule,
  findUnattachableSystems,
} from "@checkstack/catalog-common";
import {
  authorizeStreamScope,
  MAX_COUNTED_STREAMS,
  scopeResult,
} from "@checkstack/telemetry-common";
import type { TracestreamService } from "./service";
import type { SystemLinkAuthorizer } from "./system-links-auth";

/**
 * The tracestream oRPC router. Deliberately thin: every handler passes straight
 * through to {@link TracestreamService}. Auth + RLAC (listFilter / idParam /
 * create / type-scoped) are enforced by `autoAuthMiddleware` from the contract's
 * `instanceAccess`, so handlers never re-check grants (see `.claude/rules/rlac.md`).
 *
 * The ONE thing instanceAccess cannot express is authorizing the caller-supplied
 * `systemIds` on `setSystemLinks`: the stream gate proves the caller may manage
 * their stream, not that they may READ the systems they attach. `authorizeSystemLinks`
 * closes that (a stream manager cannot expose a system they cannot see) and is
 * REQUIRED - never optional. See `./system-links-auth.ts`.
 */
export function createTracestreamRouter({
  service,
  authorizeSystemLinks,
}: {
  service: TracestreamService;
  authorizeSystemLinks: SystemLinkAuthorizer;
}) {
  const os = implementContract(tracestreamContract);

  return os.router({
    // ── Stream CRUD ─────────────────────────────────────────────────────
    createStream: os.createStream.handler(async ({ input, context }) => {
      // `teamId` is consumed by the create-mode middleware (owning-team grant)
      // and must NOT reach the insert - streams have no such column.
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
          rule: tracestreamAccess.read,
        }),
      }),
    ),

    // ── Viewer reads ────────────────────────────────────────────────────
    searchTraces: os.searchTraces.handler(async ({ input }) =>
      service.searchTraces(input),
    ),

    getTrace: os.getTrace.handler(async ({ input }) => service.getTrace(input)),

    getOpBuckets: os.getOpBuckets.handler(async ({ input }) =>
      service.getOpBuckets(input),
    ),

    listServices: os.listServices.handler(async ({ input }) =>
      service.listServices(input),
    ),

    // ── Multi-stream reads (Signals explorer) ───────────────────────────
    // Handler-enforced: `authorizeStreamScope` narrows the requested scope to
    // the caller's readable streams (pure decision + behavioural tests in
    // telemetry-common `multi-stream.test.ts` and `router.rlac.test.ts`)
    // BEFORE anything is queried.
    searchTracesAcrossStreams: os.searchTracesAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, ...query } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
        });
        const page = await service.searchTracesInStreams({
          ...query,
          streamIds: scope.streamIds,
        });
        return { ...scopeResult(scope), ...page };
      },
    ),

    countTracesAcrossStreams: os.countTracesAcrossStreams.handler(
      async ({ input, context }) => {
        const { streamIds, systemIds, environmentId, from, to } = input;
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: { streamIds, systemIds, environmentId },
          loadCandidates: (s) => service.resolveStreamScope(s),
          max: MAX_COUNTED_STREAMS,
        });
        const counts = await service.countTracesInStreams({
          streamIds: scope.streamIds,
          from,
          to,
        });
        return { ...scopeResult(scope), ...counts };
      },
    ),

    listServicesAcrossStreams: os.listServicesAcrossStreams.handler(
      async ({ input, context }) => {
        const scope = await authorizeStreamScope({
          readScope: readScopeOf({ context }),
          scope: input,
          loadCandidates: (s) => service.resolveStreamScope(s),
        });
        const services = await service.listServicesInStreams({
          streamIds: scope.streamIds,
        });
        return { ...scopeResult(scope), services };
      },
    ),

    listOperations: os.listOperations.handler(async ({ input }) =>
      service.listOperations(input),
    ),

    getStreamOverview: os.getStreamOverview.handler(async ({ input }) =>
      service.getStreamOverview({ streamId: input.streamId }),
    ),

    listImportantEvents: os.listImportantEvents.handler(async ({ input }) =>
      service.listImportantEvents(input),
    ),

    findTraceById: os.findTraceById.handler(async ({ input, context }) =>
      service.findTraceById({ ...input, scope: readScopeOf({ context }) }),
    ),

    // ── System links ────────────────────────────────────────────────────
    listSystemLinks: os.listSystemLinks.handler(async ({ input }) =>
      service.listSystemLinks(input),
    ),

    setSystemLinks: os.setSystemLinks.handler(async ({ input, context }) => {
      const requested = [...new Set(input.systemIds)];
      // Existence-first: throws NOT_FOUND before any catalog round-trip, and
      // yields the persisted set so only NEWLY ADDED systems are readability-
      // checked (retained/removed ids need no read - see system-links-auth.ts).
      const persisted = await service.getSystemLinksForWrite({
        streamId: input.streamId,
      });
      const persistedSet = new Set(persisted);
      const added = requested.filter((id) => !persistedSet.has(id));
      // Authorize the ADDED systems AS the caller BEFORE persisting: a stream
      // manager cannot expose a system they cannot read (propagates FORBIDDEN).
      await authorizeSystemLinks({
        addedSystemIds: added,
        requestHeaders: context.requestHeaders,
      });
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
          qualifiedRuleId: tracestreamAccess.manage.qualifiedId,
        }),
      });
      if (unmanageable.length > 0) {
        throw new ORPCError("FORBIDDEN", {
          message: `You need the Editor role on every system you link. Not manageable: ${unmanageable.join(", ")}.`,
        });
      }
      // Linked systems are a sub-entity of the stream: the service records an
      // `updated` of it (only for a real change) in the SAME transaction.
      await service.setSystemLinks(
        { streamId: input.streamId, systemIds: requested },
        { emitHook: context.emitHook },
      );
    }),

    listStreamsForSystem: os.listStreamsForSystem.handler(
      async ({ input, context }) =>
        service.listStreamsForSystem({
          ...input,
          scope: readScopeOf({ context }),
        }),
    ),

    listLinkedStreamStatuses: os.listLinkedStreamStatuses.handler(
      async ({ input, context }) =>
        service.listLinkedStreamStatuses({
          ...input,
          scope: readScopeOf({ context }),
        }),
    ),
  });
}
