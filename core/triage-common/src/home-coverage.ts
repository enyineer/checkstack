import { z } from "zod";
import { TriageScopeSchema, type TriageScope } from "./schemas";

/**
 * The Home scope read by `getScopeSystemIds` and `getCoverageGaps`: the same
 * scope and top-bar environment the Home page passes to `getIssues`.
 */
export const HomeScopeInputSchema = z.object({
  /** Default as for `getIssues`: My teams when the caller has a team with systems, else All. */
  scope: TriageScopeSchema.optional(),
  environmentId: z
    .string()
    .max(200)
    .nullish()
    .describe(
      "Only systems of this environment (plus environment-less ones). Find ids with the catalog environment list.",
    ),
});
export type HomeScopeInput = z.infer<typeof HomeScopeInputSchema>;

export const GetScopeSystemIdsOutputSchema = z.object({
  /** Ids of the systems in the scope that the caller may see problems for. */
  systemIds: z.array(z.string().max(200)).max(100_000),
});
export type GetScopeSystemIdsOutput = z.infer<typeof GetScopeSystemIdsOutputSchema>;

/** One kind of coverage gap Home counts ("without owner"). */
export const CoverageGapSchema = z.object({
  /** Stable id of the gap kind, e.g. `no-owner`. */
  id: z.string().max(100),
  /** Short label, sentence case, to follow the count: "without owner". */
  label: z.string().max(100),
  /** How many systems of the scope have the gap (never 0: empty gaps are omitted). */
  count: z.number().int().min(1),
  /** Where to fix or list them. */
  href: z.string().max(500),
});
export type CoverageGap = z.infer<typeof CoverageGapSchema>;

export const GetCoverageGapsOutputSchema = z.object({
  items: z.array(CoverageGapSchema).max(50),
  /** True when a contributor failed or timed out: the list may be missing a gap. */
  partial: z.boolean(),
});
export type GetCoverageGapsOutput = z.infer<typeof GetCoverageGapsOutputSchema>;

// ─── The filtered list a gap opens ───────────────────────────────────────────

/** `getCoverageGapSystems` input: the gap id plus the Home scope the count was made for. */
export const GetCoverageGapSystemsInputSchema = HomeScopeInputSchema.extend({
  /** The gap id from `getCoverageGaps` (`no-owner`, `no-checks`, ...). */
  gapId: z.string().min(1).max(100),
});
export type GetCoverageGapSystemsInput = z.infer<typeof GetCoverageGapSystemsInputSchema>;

export const GetCoverageGapSystemsOutputSchema = z.object({
  /** The systems of the scope that have the gap: exactly the ones its count counted. */
  systemIds: z.array(z.string().max(200)).max(100_000),
});
export type GetCoverageGapSystemsOutput = z.infer<typeof GetCoverageGapSystemsOutputSchema>;

/**
 * The query parameters of a coverage-gap link. A contributor builds its `href`
 * with {@link buildCoverageGapHref}; the list it opens reads them back with
 * {@link parseCoverageGapParams}, so the two cannot drift.
 */
export const COVERAGE_GAP_PARAM = {
  coverage: "coverage",
  scope: "scope",
  environment: "environment",
} as const;

/** `path?coverage=<gapId>&scope=<scope>[&environment=<id>]`. */
export function buildCoverageGapHref({
  path,
  gapId,
  scope,
  environmentId,
}: {
  path: string;
  gapId: string;
  scope?: TriageScope;
  environmentId?: string | null;
}): string {
  const params = new URLSearchParams({ [COVERAGE_GAP_PARAM.coverage]: gapId });
  if (scope) params.set(COVERAGE_GAP_PARAM.scope, scope);
  if (environmentId) params.set(COVERAGE_GAP_PARAM.environment, environmentId);
  return `${path}?${params.toString()}`;
}

/** The coverage filter of a URL, or `undefined` when it carries none. */
export interface CoverageGapParams {
  gapId: string;
  scope?: TriageScope;
  environmentId?: string;
}

export function parseCoverageGapParams({
  params,
}: {
  params: URLSearchParams;
}): CoverageGapParams | undefined {
  const gapId = params.get(COVERAGE_GAP_PARAM.coverage)?.trim();
  if (!gapId) return undefined;
  const scope = TriageScopeSchema.safeParse(params.get(COVERAGE_GAP_PARAM.scope));
  const environmentId = params.get(COVERAGE_GAP_PARAM.environment)?.trim();
  return {
    gapId,
    scope: scope.success ? scope.data : undefined,
    environmentId: environmentId || undefined,
  };
}
