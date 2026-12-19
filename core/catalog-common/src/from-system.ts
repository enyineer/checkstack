/**
 * Query param naming the system a detail page was opened from (an incident
 * or maintenance reached from a system's history), so the page can link
 * back. It used to be `from`, which now belongs to the global time range.
 */
export const FROM_SYSTEM_PARAM = "fromSystem";

/** Pre-Porcelain name of {@link FROM_SYSTEM_PARAM}; still read for old links. */
const LEGACY_FROM_SYSTEM_PARAM = "from";

/**
 * The system id a page was opened from. Reads `fromSystem`, then the legacy
 * `from` param, ignoring a `from` that is a time expression (`now-6h`, an
 * ISO date) rather than an id.
 */
export function readFromSystemParam({
  params,
}: {
  params: URLSearchParams;
}): string | undefined {
  const current = params.get(FROM_SYSTEM_PARAM);
  if (current) return current;
  const legacy = params.get(LEGACY_FROM_SYSTEM_PARAM);
  if (!legacy || legacy.startsWith("now") || /^\d{4}-\d{2}-\d{2}/.test(legacy)) {
    return undefined;
  }
  return legacy;
}
