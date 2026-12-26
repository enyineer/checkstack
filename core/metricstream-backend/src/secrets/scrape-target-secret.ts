import type { InternalSecretsService } from "@checkstack/secrets-backend";

/**
 * Scrape-target bearer-token secret storage.
 *
 * DECISION (mirrors the healthcheck config-secret mechanism, adapted to a
 * single bespoke field): a Prometheus scrape target may carry an optional bearer
 * token, stored ENCRYPTED AT REST via the platform's `InternalSecretsService` -
 * the SAME always-writable local AES-GCM store healthcheck's config-secret
 * channel uses. The `metric_scrape_targets.bearer_token_secret` column NEVER
 * holds plaintext; it holds one of:
 *   - a MARKER `__mssecret__:<targetId>` (an inline token was extracted to an
 *     internal secret keyed by this target), or
 *   - a `${{ secrets.NAME }}` REFERENCE (resolved against the active backend at
 *     scrape time), or
 *   - NULL (no token).
 *
 * We do NOT reuse healthcheck's `ConfigSecretChannel` schema-walk here because a
 * scrape target is a bespoke CRUD resource, not a DynamicForm-driven config with
 * `x-secret` leaves - a single-field helper is the right granularity. The
 * internal-secret KEY PARTS and the marker PREFIX are FROZEN (a released target's
 * secret is keyed by them; changing either orphans stored tokens).
 */

/** FROZEN marker prefix for a metricstream inline secret. */
export const METRICSTREAM_SECRET_MARKER_PREFIX = "__mssecret__:";

/** FROZEN internal-secret key parts for a scrape target's bearer token. */
export function scrapeBearerKeyParts(targetId: string): string[] {
  return ["metricstream", "scrape-target", targetId, "bearerToken"];
}

/**
 * Delete a target's stored inline bearer secret (best-effort). Call on target
 * delete, and when an update clears or replaces an inline token.
 */
export async function clearScrapeTargetBearer({
  internalSecrets,
  targetId,
}: {
  internalSecrets: InternalSecretsService;
  targetId: string;
}): Promise<void> {
  await internalSecrets.delete({ parts: scrapeBearerKeyParts(targetId) });
}
