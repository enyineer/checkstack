import { createHash } from "node:crypto";
import { z } from "zod";

/**
 * RelayState prefix marking a Connect ("link this IdP account to the signed-in
 * user"). Any other RelayState (e.g. an IdP-initiated target URL) is ignored,
 * so a plain SSO never turns into a failed Connect.
 */
export const LINK_INTENT_RELAY_PREFIX = "checkstack-link:";

/** RelayState carrying a link intent, or undefined for an ordinary sign-in. */
export const linkIntentRelayState = ({
  linkIntent,
}: {
  linkIntent: string | undefined;
}): string | undefined => {
  if (!linkIntent) return undefined;
  // Tokens are base64url; refuse anything else so RelayState stays inert.
  if (!/^[\w-]{16,200}$/.test(linkIntent)) return undefined;
  return `${LINK_INTENT_RELAY_PREFIX}${linkIntent}`;
};

/** The link intent a RelayState carries, if it is a Connect. */
export const linkIntentFromRelayState = ({
  relayState,
}: {
  relayState: string | undefined;
}): string | undefined => {
  if (!relayState?.startsWith(LINK_INTENT_RELAY_PREFIX)) return undefined;
  const token = relayState.slice(LINK_INTENT_RELAY_PREFIX.length);
  return /^[\w-]{16,200}$/.test(token) ? token : undefined;
};

/**
 * Helper to extract attribute value from SAML assertion
 * Handles both single values and arrays (takes first element)
 */
export const extractAttribute = ({
  attributes,
  attributeName,
}: {
  attributes: Record<string, unknown>;
  attributeName: string;
}): string | undefined => {
  const value = attributes[attributeName];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    // Only a scalar is a value: `String(null)` or `String({})` would hand the
    // caller the literal "null" / "[object Object]" as an email or name.
    const first: unknown = value[0];
    if (typeof first === "string") return first;
    if (typeof first === "number" && Number.isFinite(first)) {
      return first.toString();
    }
  }
  return undefined;
};

/**
 * Helper to extract groups from SAML assertion (multi-valued attribute)
 * Returns all groups as an array of strings
 */
export const extractGroups = ({
  attributes,
  groupAttribute,
}: {
  attributes: Record<string, unknown>;
  groupAttribute: string;
}): string[] => {
  const value = attributes[groupAttribute];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.map(String);
  return [];
};

/** Minimum time a consumed assertion stays blocked (covers clock drift). */
const MIN_REPLAY_RETENTION_MS = 5 * 60 * 1000;
/** Retention when the assertion carries no expiry at all. */
const DEFAULT_REPLAY_RETENTION_MS = 24 * 60 * 60 * 1000;

const assertionExtractSchema = z
  .object({
    issuer: z.unknown().optional(),
    nameID: z.unknown().optional(),
    audience: z.unknown().optional(),
    conditions: z
      .object({
        notBefore: z.string().optional(),
        notOnOrAfter: z.string().optional(),
      })
      .partial()
      .optional(),
    sessionIndex: z
      .object({
        authnInstant: z.string().optional(),
        sessionNotOnOrAfter: z.string().optional(),
        sessionIndex: z.string().optional(),
      })
      .partial()
      .optional(),
  })
  .loose();

const parseDate = (value: string | undefined): Date | undefined => {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

/**
 * Derive the replay-protection key of a parsed SAML login response.
 *
 * Only fields samlify extracts from the SIGNATURE-VERIFIED assertion are used
 * (issuer, subject, audience, conditions, authn statement), so re-wrapping a
 * captured assertion in a new `<Response>` (new Response ID) still yields the
 * same key. The validity window (`NotBefore` / `NotOnOrAfter` / `AuthnInstant`
 * / `SessionIndex`) makes every legitimately issued assertion distinct.
 *
 * Returns `undefined` when the assertion carries none of those per-issuance
 * fields: two legitimate logins would then be indistinguishable, so replay
 * detection is skipped rather than locking the user out.
 *
 * `expiresAt` is how long the key must stay consumed: the assertion's own
 * `NotOnOrAfter` (or the session's), at least a few minutes for clock drift.
 */
export const assertionReplayKey = ({
  extract,
  now = new Date(),
}: {
  extract: unknown;
  now?: Date;
}): { id: string; expiresAt: Date } | undefined => {
  const parsed = assertionExtractSchema.safeParse(extract);
  if (!parsed.success) return undefined;
  const { issuer, nameID, audience, conditions, sessionIndex } = parsed.data;

  const hasPerIssuanceField = Boolean(
    conditions?.notBefore ||
      conditions?.notOnOrAfter ||
      sessionIndex?.authnInstant ||
      sessionIndex?.sessionIndex,
  );
  if (!hasPerIssuanceField) return undefined;

  const id = createHash("sha256")
    .update(
      JSON.stringify({ issuer, nameID, audience, conditions, sessionIndex }),
    )
    .digest("hex");

  const validUntil =
    parseDate(conditions?.notOnOrAfter) ??
    parseDate(sessionIndex?.sessionNotOnOrAfter) ??
    new Date(now.getTime() + DEFAULT_REPLAY_RETENTION_MS);
  const minimum = now.getTime() + MIN_REPLAY_RETENTION_MS;
  const expiresAt = new Date(Math.max(validUntil.getTime(), minimum));

  return { id, expiresAt };
};

/** Timeout for fetching IdP metadata from its URL. */
export const IDP_METADATA_FETCH_TIMEOUT_MS = 10_000;
/** How long fetched IdP metadata is reused before it is fetched again. */
export const IDP_METADATA_CACHE_TTL_MS = 60 * 60 * 1000;

/** The subset of the platform cache provider this module needs. */
export interface MetadataCache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
}

/**
 * Fetch IdP metadata XML from `url`, reusing a cached copy for
 * {@link IDP_METADATA_CACHE_TTL_MS}. Without the cache every SAML request (login,
 * ACS, SP metadata) re-downloaded the metadata; without a timeout a hanging IdP
 * endpoint tied up the request indefinitely. The cache is the platform's shared
 * cache (cluster-wide with a distributed provider); it only holds a copy of
 * public, externally-owned data, so a per-pod copy is merely a cache miss.
 */
export const fetchIdpMetadata = async ({
  url,
  cache,
  fetchImpl = fetch,
  timeoutMs = IDP_METADATA_FETCH_TIMEOUT_MS,
  ttlMs = IDP_METADATA_CACHE_TTL_MS,
}: {
  url: string;
  cache: MetadataCache | undefined;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  ttlMs?: number;
}): Promise<string> => {
  const key = `idp-metadata:${createHash("sha256").update(url).digest("hex")}`;
  const cached = await cache?.get<string>(key).catch(() => {});
  if (typeof cached === "string" && cached.length > 0) return cached;

  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch IdP metadata: ${response.status}`);
  }
  const xml = await response.text();
  await cache?.set(key, xml, ttlMs).catch(() => {});
  return xml;
};
