import { containsPattern, namesToResources } from "@checkstack/backend-api";
import type {
  RpcService,
  RpcClient,
  EmitHookFn,
  SafeDatabase,
  ResourceRegistration,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  createEnvironmentValidator,
  type TelemetrySourceLifecycle,
} from "@checkstack/telemetry-backend-api";
import { CatalogApi, catalogEnvironmentExists } from "@checkstack/catalog-common";
import { ilike, inArray } from "drizzle-orm";
import { metricstreamContract } from "@checkstack/metricstream-common";
import type * as schema from "../schema";
import { metricStreams } from "../schema";
import type { Storage } from "../storage";
import { createMetricstreamService } from "./service";
import { createMetricstreamRouter } from "./router";
import { createSystemLinksReadableAuthorizer } from "./system-links-auth";
import { createSystemLinkOperations } from "./system-links";

/**
 * Register the metricstream oRPC router (stream CRUD, tokens, autocomplete +
 * viewer reads, system links) and the `metricstream.stream` resource resolver so
 * Teams can render grant names (rlac.md checklist #4). Prometheus scrape targets
 * are no longer a metricstream resource - they are telemetry-platform source
 * instances (`metricstream.prometheus-scrape`).
 */
export function registerApi({
  rpc,
  db,
  storage,
  logger,
  registration,
  rpcClient,
  sourceLifecycle,
  internalUrl,
  onStreamDeleted,
}: {
  rpc: RpcService;
  db: SafeDatabase<typeof schema>;
  storage: Storage;
  logger: Logger;
  /** The `metricstream.stream` resource registration (resolver + inheritance). */
  registration: ResourceRegistration;
  rpcClient?: RpcClient;
  /**
   * Telemetry source-lifecycle service, forwarded to the service so
   * `deleteStream` cascades the deletion to bound telemetry sources. Optional so
   * tests can omit it; wire `telemetrySourceLifecycleRef` in `index.ts`.
   */
  sourceLifecycle?: TelemetrySourceLifecycle;
  /** Internal base URL for the caller-scoped system-links readability gate. */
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
  const baseService = createMetricstreamService({
    db,
    storage,
    logger,
    rpcClient,
    sourceLifecycle,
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

  rpc.registerRouter({
    router: createMetricstreamRouter({
      service,
      assertLinkedSystemsReadable: createSystemLinksReadableAuthorizer({
        internalUrl,
      }),
    }),
    contract: metricstreamContract,
  }
  );

  // Resolve/search stream names for the Teams admin UI (team grants are stored
  // as opaque `metricstream.stream:<id>` rows). Registered under the SAME
  // qualified type the access rule keys grants on (rlac.md checklist #4).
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
        .select({ id: metricStreams.id, name: metricStreams.name })
        .from(metricStreams)
        .where(inArray(metricStreams.id, ids));
      return namesToResources({ names: new Map(rows.map((r) => [r.id, r.name])) });
    },
    search: async ({ query, limit }) => {
      const rows = await db
        .select({ id: metricStreams.id, name: metricStreams.name })
        .from(metricStreams)
        .where(ilike(metricStreams.name, containsPattern(query)))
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
