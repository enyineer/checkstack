import { z } from "zod";
import {
  ResourceIdSchema,
  SYSTEM_FILTER_PARAM,
  readSystemFilter,
  resolveRoute,
  trimCharsEnd,
} from "@checkstack/common";
import { dashboardsRoutes } from "./routes";

/**
 * The ad-hoc query page (`/dashboards/explore`): one dashboard data-source
 * query, previewed without a dashboard, that can be saved into a new
 * dashboard. Any surface can open it seeded with a query ("Open as query" in
 * the Signals explorer) through {@link buildExploreQueryHref}; the page reads
 * the seed back with {@link readExploreQueryParams}.
 *
 * URL: `?ds=<dataSourceId>&q=<base64url(JSON query)>&system=<systemId>`. The
 * query is untrusted input: the page validates it against the data source's
 * own query schema before using it.
 */

/** Max encoded query length accepted from a URL (keeps links sane). */
export const MAX_EXPLORE_QUERY_PARAM_LENGTH = 8000;

export const ExploreQuerySeedSchema = z.object({
  dataSourceId: ResourceIdSchema,
  query: z.record(z.string(), z.unknown()),
  systemId: ResourceIdSchema.optional(),
});
export type ExploreQuerySeed = z.infer<typeof ExploreQuerySeedSchema>;

function toBase64Url({ text }: { text: string }): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCodePoint(byte);
  return trimCharsEnd({
    value: btoa(binary).replaceAll("+", "-").replaceAll("/", "_"),
    chars: "=",
  });
}

function fromBase64Url({ encoded }: { encoded: string }): string {
  const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);
  return new TextDecoder().decode(bytes);
}

/** Href of the ad-hoc query page seeded with one query. */
export function buildExploreQueryHref(seed: ExploreQuerySeed): string {
  const parsed = ExploreQuerySeedSchema.parse(seed);
  const params = new URLSearchParams();
  params.set("ds", parsed.dataSourceId);
  params.set("q", toBase64Url({ text: JSON.stringify(parsed.query) }));
  if (parsed.systemId) params.set(SYSTEM_FILTER_PARAM, parsed.systemId);
  return `${resolveRoute(dashboardsRoutes.routes.explore)}?${params.toString()}`;
}

/**
 * Read the seed from the page's search params. Returns `undefined` when no
 * data source is named; a malformed or oversized `q` yields an empty query
 * (the page then starts from the data source's defaults).
 */
export function readExploreQueryParams({
  params,
}: {
  params: URLSearchParams;
}): ExploreQuerySeed | undefined {
  const dataSourceId = params.get("ds")?.trim();
  if (!dataSourceId) return undefined;
  const systemId = readSystemFilter({ searchParams: params })?.trim();
  let query: Record<string, unknown> = {};
  const raw = params.get("q");
  if (raw && raw.length <= MAX_EXPLORE_QUERY_PARAM_LENGTH) {
    try {
      const decoded: unknown = JSON.parse(fromBase64Url({ encoded: raw }));
      const record = z.record(z.string(), z.unknown()).safeParse(decoded);
      if (record.success) query = record.data;
    } catch {
      query = {};
    }
  }
  const seed = ExploreQuerySeedSchema.safeParse({
    dataSourceId,
    query,
    systemId,
  });
  return seed.success ? seed.data : undefined;
}
