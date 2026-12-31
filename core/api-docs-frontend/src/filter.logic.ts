import {
  searchEndpointList,
  type Availability,
  type EndpointSummary,
} from "@checkstack/api-docs-common";

export type EffectFilter = "all" | "read" | "write";
export type AudienceFilter = "key" | "all";

export interface EndpointFilters {
  query: string;
  effect: EffectFilter;
  /** `key`: endpoints an application key can call; `all`: also browser-only and backend ones. */
  audience: AudienceFilter;
  /** Empty string = every plugin. */
  plugin: string;
  /** Only endpoints the signed-in caller can call (team grants included). */
  mineOnly: boolean;
  includeDeprecated: boolean;
}

export const DEFAULT_FILTERS: EndpointFilters = {
  query: "",
  effect: "all",
  audience: "key",
  plugin: "",
  mineOnly: false,
  includeDeprecated: true,
};

/**
 * Apply every filter and the search. `availabilityOf` is the caller's verdict
 * per endpoint (undefined while the caller's access is still loading: the
 * "mine only" filter then keeps everything instead of flashing an empty list).
 */
export function filterEndpoints({
  endpoints,
  filters,
  availabilityOf,
}: {
  endpoints: readonly EndpointSummary[];
  filters: EndpointFilters;
  availabilityOf: (endpoint: EndpointSummary) => Availability | undefined;
}): EndpointSummary[] {
  const base = endpoints.filter((endpoint) => {
    if (filters.audience === "key" && !endpoint.externallyAccessible) return false;
    if (filters.plugin && endpoint.plugin !== filters.plugin) return false;
    if (filters.effect === "read" && endpoint.effect !== "read") return false;
    if (filters.effect === "write" && endpoint.effect === "read") return false;
    if (!filters.includeDeprecated && endpoint.deprecated) return false;
    if (filters.mineOnly) {
      const verdict = availabilityOf(endpoint);
      if (verdict !== undefined && !verdict.available) return false;
    }
    return true;
  });
  return searchEndpointList({ endpoints: base, query: filters.query });
}

export interface EndpointGroup {
  plugin: string;
  title: string;
  endpoints: EndpointSummary[];
}

/** Group by plugin, sorted by plugin title; endpoints keep their incoming order. */
export function groupByPlugin({
  endpoints,
}: {
  endpoints: readonly EndpointSummary[];
}): EndpointGroup[] {
  const groups = new Map<string, EndpointGroup>();
  for (const endpoint of endpoints) {
    const group = groups.get(endpoint.plugin) ?? {
      plugin: endpoint.plugin,
      title: endpoint.pluginTitle,
      endpoints: [],
    };
    group.endpoints.push(endpoint);
    groups.set(endpoint.plugin, group);
  }
  return [...groups.values()].toSorted((a, b) => a.title.localeCompare(b.title));
}

/** Split `plugin.procedure` (the deep-link id) at the first dot. */
export function parseEndpointId({
  id,
}: {
  id: string | null | undefined;
}): { plugin: string; procedure: string } | undefined {
  if (!id) return undefined;
  const dot = id.indexOf(".");
  if (dot <= 0 || dot === id.length - 1) return undefined;
  return { plugin: id.slice(0, dot), procedure: id.slice(dot + 1) };
}
