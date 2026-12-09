import { implement, ORPCError } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type ContractRegistry,
  type RpcContext,
} from "@checkstack/backend-api";
import {
  apiDocsContract,
  searchEndpointList,
  type ApiOverview,
  type EndpointDetail,
  type EndpointSummary,
} from "@checkstack/api-docs-common";
import {
  buildDetail,
  buildOverview,
  collectEntries,
  prettifyPluginId,
  summarizeEntry,
} from "./catalog";

const DEFAULT_LIMIT = 25;

export interface ApiDocsService {
  getOverview(): ApiOverview;
  search(props: {
    query?: string;
    plugin?: string;
    effect?: EndpointSummary["effect"];
    includeInternal?: boolean;
    limit?: number;
    offset?: number;
  }): { total: number; endpoints: EndpointSummary[] };
  getEndpoint(props: { plugin: string; procedure: string }): EndpointDetail | undefined;
}

/**
 * The docs service over the live contract registry. Re-reads the registry on
 * every call (a plugin installed at runtime shows up at once); the work is a
 * walk over a few hundred procedures, so there is nothing worth caching.
 */
export function createApiDocsService({
  registry,
  getBaseUrl,
  keyPageUrl,
}: {
  registry: ContractRegistry;
  getBaseUrl: () => string;
  keyPageUrl: string;
}): ApiDocsService {
  const titleOf = (pluginId: string): string =>
    registry.getPluginTitle?.(pluginId) ?? prettifyPluginId({ pluginId });
  const entries = () =>
    collectEntries({
      contracts: registry.getContracts(),
      getVersion: registry.getVersion?.bind(registry),
    });

  return {
    getOverview: () =>
      buildOverview({
        entries: entries(),
        titleOf,
        baseUrl: getBaseUrl(),
        keyPageUrl,
      }),
    search: ({ query, plugin, effect, includeInternal, limit, offset }) => {
      const all = entries()
        .map((entry) => summarizeEntry({ entry, pluginTitle: titleOf(entry.plugin) }))
        .filter(
          (e) =>
            (includeInternal === true || e.externallyAccessible) &&
            (plugin === undefined || e.plugin === plugin) &&
            (effect === undefined || e.effect === effect),
        );
      const matches = searchEndpointList({ endpoints: all, query });
      const start = offset ?? 0;
      return {
        total: matches.length,
        endpoints: matches.slice(start, start + (limit ?? DEFAULT_LIMIT)),
      };
    },
    getEndpoint: ({ plugin, procedure }) => {
      const entry = entries().find(
        (e) => e.plugin === plugin && e.procedure === procedure,
      );
      return entry
        ? buildDetail({ entry, pluginTitle: titleOf(plugin), baseUrl: getBaseUrl() })
        : undefined;
    },
  };
}

export function createApiDocsRouter({ service }: { service: ApiDocsService }) {
  const os = implement(apiDocsContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
    getOverview: os.getOverview.handler(() => service.getOverview()),
    searchEndpoints: os.searchEndpoints.handler(({ input }) =>
      service.search(input ?? {}),
    ),
    getEndpoint: os.getEndpoint.handler(({ input }) => {
      const detail = service.getEndpoint(input);
      if (!detail) {
        throw new ORPCError("NOT_FOUND", {
          message: `No endpoint ${input.plugin}.${input.procedure}. Use searchEndpoints to find the exact plugin and procedure.`,
        });
      }
      return detail;
    }),
  });
}
