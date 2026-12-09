import {
  FeatureKeySchema,
  isReportableRouteId,
  NAV_SOURCES,
  type NavSource,
} from "@checkstack/usage-reporting-common";

/**
 * Counter rows share one table; the key prefix says what a row is. Every
 * encoder validates against the closed vocabulary so a bad key can never be
 * stored, and every decoder re-validates so a bad stored key can never be
 * reported.
 */
const FEATURE_PREFIX = "f:";
const ROUTE_PREFIX = "r:";
const NAV_PREFIX = "n:";

export const LEGACY_REDIRECT_KEY = "x:legacy";
export const NOT_FOUND_KEY = "x:notfound";
/**
 * Keys or events this instance had to drop (a per-day key cap or a full
 * buffer). Always admitted by the stores, whatever the cap says.
 */
export const DROPPED_KEY = "x:dropped";

export type DecodedCounter =
  | { kind: "feature"; key: string }
  | { kind: "route"; routeId: string }
  | { kind: "nav"; source: NavSource }
  | { kind: "legacyRedirect" }
  | { kind: "notFound" }
  | { kind: "dropped" };

/** The stored key for a feature counter, or undefined if it is not a valid key. */
export function encodeFeatureKey({ key }: { key: string }): string | undefined {
  return FeatureKeySchema.safeParse(key).success
    ? `${FEATURE_PREFIX}${key}`
    : undefined;
}

export function encodeRouteKey({
  routeId,
}: {
  routeId: string;
}): string | undefined {
  return isReportableRouteId({ routeId })
    ? `${ROUTE_PREFIX}${routeId}`
    : undefined;
}

export function encodeNavKey({ source }: { source: string }): string | undefined {
  return (NAV_SOURCES as readonly string[]).includes(source)
    ? `${NAV_PREFIX}${source}`
    : undefined;
}

export function decodeCounterKey({
  stored,
}: {
  stored: string;
}): DecodedCounter | undefined {
  if (stored === LEGACY_REDIRECT_KEY) return { kind: "legacyRedirect" };
  if (stored === NOT_FOUND_KEY) return { kind: "notFound" };
  if (stored === DROPPED_KEY) return { kind: "dropped" };
  if (stored.startsWith(FEATURE_PREFIX)) {
    const key = stored.slice(FEATURE_PREFIX.length);
    return encodeFeatureKey({ key }) ? { kind: "feature", key } : undefined;
  }
  if (stored.startsWith(ROUTE_PREFIX)) {
    const routeId = stored.slice(ROUTE_PREFIX.length);
    return encodeRouteKey({ routeId }) ? { kind: "route", routeId } : undefined;
  }
  if (stored.startsWith(NAV_PREFIX)) {
    const source = stored.slice(NAV_PREFIX.length);
    return encodeNavKey({ source })
      ? { kind: "nav", source: source as NavSource }
      : undefined;
  }
  return undefined;
}
