/**
 * First-party plugin identification. Only plugins that ship with this
 * repository may appear in a report by id; a third-party plugin's name (or any
 * id derived from it) could identify an organisation, so third parties are a
 * count only.
 */

import { SHELL_ROUTE_IDS } from "@checkstack/usage-reporting-common";

const SCOPE = "@checkstack/";
const HALF_SUFFIX = /-(?:backend|frontend|common)$/;

/** `@checkstack/catalog-backend` -> `catalog`; undefined for any other name. */
export function pluginIdFromPackageName({
  name,
}: {
  name: string;
}): string | undefined {
  if (!name.startsWith(SCOPE)) return undefined;
  const id = name.slice(SCOPE.length).replace(HALF_SUFFIX, "");
  return id.length > 0 ? id : undefined;
}

/**
 * Plugin ids are matched ignoring hyphens: a few first-party plugins register
 * under an id that differs from their package name only by hyphens
 * (`status-page-backend` registers `statuspage`).
 */
const normalize = ({ id }: { id: string }): string =>
  id.toLowerCase().replaceAll("-", "");

export interface FirstPartyMatcher {
  /** True only for the id of a first-party plugin. */
  isFirstPartyPluginId(id: string | undefined): boolean;
  /** True when the leading plugin-id segment of `<id>.<rest>` / `<id>_<rest>` is first-party. */
  isFirstPartyScoped(value: string | undefined): boolean;
  readonly size: number;
}

/** The segment before the first `.`, `_` or `:`: a plugin id in scoped names. */
export function leadingSegment({ value }: { value: string }): string {
  const index = value.search(/[._:]/);
  return index === -1 ? value : value.slice(0, index);
}

export function createFirstPartyMatcher({
  pluginIds,
}: {
  pluginIds: Iterable<string>;
}): FirstPartyMatcher {
  const set = new Set<string>();
  for (const id of pluginIds) set.add(normalize({ id }));
  const isFirstPartyPluginId = (id: string | undefined): boolean =>
    id !== undefined && id.length > 0 && set.has(normalize({ id }));
  return {
    isFirstPartyPluginId,
    isFirstPartyScoped: (value) =>
      value !== undefined && isFirstPartyPluginId(leadingSegment({ value })),
    size: set.size,
  };
}

/** A matcher that recognises nothing: the safe default before facts load. */
export const NO_FIRST_PARTY: FirstPartyMatcher = createFirstPartyMatcher({
  pluginIds: [],
});

/**
 * Whether a route id may be counted or reported: one of the closed shell page
 * ids (Home), or an id whose plugin segment is first-party. A third-party
 * plugin's pages are never counted by name.
 */
export function isCountableRouteId({
  routeId,
  firstParty,
}: {
  routeId: string;
  firstParty: FirstPartyMatcher;
}): boolean {
  return (
    (SHELL_ROUTE_IDS as readonly string[]).includes(routeId) ||
    firstParty.isFirstPartyPluginId(leadingSegment({ value: routeId }))
  );
}
