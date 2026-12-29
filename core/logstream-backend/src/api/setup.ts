import { containsPattern, namesToResources } from "@checkstack/backend-api";
import type {
  SafeDatabase,
  RpcService,
  RpcClient,
  EventBus,
  EmitHookFn,
  ResourceRegistration,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  createEnvironmentValidator,
  type TelemetrySourceLifecycle,
} from "@checkstack/telemetry-backend-api";
import { CatalogApi, catalogEnvironmentExists } from "@checkstack/catalog-common";
import type { SignalService } from "@checkstack/signal-common";
import { ilike, inArray } from "drizzle-orm";
import { logstreamContract } from "@checkstack/logstream-common";
import type * as schema from "../schema";
import { logStreams } from "../schema";
import type { Storage } from "../storage";
import { createLogstreamService, type IngestCountersReader } from "./service";
import { createLogstreamRouter } from "./router";
import { createSystemLinkAuthorizer } from "./system-links-auth";
import { createSystemLinkOperations } from "./system-links";
import { createPatternReferenceChecker } from "../health/pattern-references";
import { createCallerPatternAlertFinder } from "../health/pattern-alerts";

/**
 * Register the logstream oRPC router (stream CRUD, tokens, viewer reads) and the
 * `logstream.stream` resource resolver so Teams can render grant names
 * (plan §8, rlac.md checklist #4).
 */
export function registerApi({
  rpc,
  db,
  storage,
  signalService: _signalService,
  logger,
  rpcClient,
  sourceLifecycle,
  eventBus,
  registration,
  ingestCounters,
  internalUrl,
  onStreamDeleted,
}: {
  rpc: RpcService;
  db: SafeDatabase<typeof schema>;
  storage: Storage;
  signalService: SignalService;
  logger: Logger;
  /**
   * Platform RPC client, forwarded to the service so `deleteStream` can clean
   * up the stream's team grants via auth's `deleteObjectRelations`. Optional so
   * tests can omit it; wire `coreServices.rpcClient` in `index.ts`.
   */
  rpcClient?: RpcClient;
  /**
   * Telemetry source-lifecycle service, forwarded to the service so
   * `deleteStream` cascades the deletion to bound telemetry sources. Optional so
   * tests can omit it; wire `telemetrySourceLifecycleRef` in `index.ts`.
   */
  sourceLifecycle?: TelemetrySourceLifecycle;
  /**
   * Platform event bus, forwarded to the service so token mutations broadcast
   * `logstream.tokens.invalidated` to every pod's ingest area. Optional so
   * tests can omit it; wire `coreServices.eventBus` in `index.ts`.
   */
  eventBus?: EventBus;
  /** The `logstream.stream` resource registration (resolver + inheritance). */
  registration: ResourceRegistration;
  /**
   * Optional per-pod ingest counter accessor exposed by the ingest area. When
   * absent, the overview page's `counters` field is `null` (durable rates come
   * from the buckets regardless).
   */
  ingestCounters?: IngestCountersReader;
  /**
   * Loopback base URL for the user-scoped catalog client behind the
   * `setSystemLinks` readability gate (re-enters the live router AS the caller).
   * Passed from `index.ts` like the other stream plugins.
   */
  internalUrl: string;
  /** Called after a stream was deleted (removes its problems). */
  onStreamDeleted?: (args: { streamId: string }) => Promise<void>;
}): {
  /** Drop every link to a deleted catalog system (and announce it). */
  removeSystemLinks(args: {
    systemId: string;
    emitHook: EmitHookFn;
  }): Promise<string[]>;
} {
  const onLinksChanged = () => registration.linksChanged();
  const beforeLinksChange = registration.beforeLinksChange;
  const baseService = createLogstreamService({
    db,
    storage,
    logger,
    rpcClient,
    sourceLifecycle,
    eventBus,
    ingestCounters,
    // `deletePattern` refuses to orphan a referencing health check; the checker
    // enumerates health-check configs via the sanctioned cross-plugin RPC.
    findReferencingChecks: createPatternReferenceChecker({ rpcClient }),
    validateEnvironment: createEnvironmentValidator({
      environmentExists: catalogEnvironmentExists({
        client: rpcClient?.forPlugin(CatalogApi),
      }),
    }),
    onLinksChanged,
    beforeLinksChange,
  });
  const service: typeof baseService = {
    ...baseService,
    deleteStream: async (input, options) => {
      const result = await baseService.deleteStream(input, options);
      await onStreamDeleted?.({ streamId: input.id });
      return result;
    },
  };

  // Team access inheritance: a stream follows the system(s) it is linked to.
  // Configuration kind: a role on ANY linked system reads it; changing it (and
  // its links) needs the Editor role on EVERY linked system; a stream linked
  // only to private systems is hidden from global readers without a team role.
  const links = createSystemLinkOperations({
    db,
    onLinksChanged,
    beforeLinksChange,
  });

  // Per-request gate for `setSystemLinks`: re-enters catalog AS the caller to
  // verify every newly-added system is readable (injected so tests can
  // substitute a deterministic authorizer without an HTTP round-trip).
  const authorizeSystemLinks = createSystemLinkAuthorizer({ internalUrl });

  rpc.registerRouter({
    router: createLogstreamRouter({
      service,
      authorizeSystemLinks,
      // Reads a pattern's existing alerts AS the caller (their own
      // health-check read access decides what they see).
      findPatternAlerts: createCallerPatternAlertFinder({ internalUrl }),
    }),
    contract: logstreamContract,
  }
  );

  // Resolve/search stream names for the Teams admin UI (team grants are stored
  // as opaque `logstream.stream:<id>` rows) and publish the stream -> system
  // links for the inheritance edge declared in `index.ts`.
  registration.provide({
    links: {
      parentsOf: ({ childIds }) =>
        links.listSystemIdsByStreams({ streamIds: childIds }),
      childrenOf: ({ parentIds }) =>
        links.listStreamIdsBySystems({ systemIds: parentIds }),
    },
    resolver: {
    resolve: async ({ ids }) => {
      if (ids.length === 0) return namesToResources({ names: new Map() });
      const rows = await db
        .select({ id: logStreams.id, name: logStreams.name })
        .from(logStreams)
        .where(inArray(logStreams.id, ids));
      return namesToResources({ names: new Map(rows.map((r) => [r.id, r.name])) });
    },
    search: async ({ query, limit }) => {
      const rows = await db
        .select({ id: logStreams.id, name: logStreams.name })
        .from(logStreams)
        .where(ilike(logStreams.name, containsPattern(query)))
        .limit(limit);
      return { items: rows };
    },
    },
  });

  return {
    removeSystemLinks: ({ systemId, emitHook }) =>
      links.removeLinksForSystem({ systemId }, { emitHook }),
  };
}
