import { boundedFetch } from "@checkstack/backend-api";
import { createHash } from "node:crypto";
import { z } from "zod";
import * as samlify from "samlify";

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
 * Cookie that binds a Connect to the browser that started it. `/saml/login`
 * sets it only after `bindLinkIntent` confirmed the request carries the
 * session that minted the intent; the ACS requires it and clears it. The
 * identity provider answers with a cross-site POST, so the cookie must be
 * `SameSite=None` (which browsers only accept with `Secure`; a localhost
 * origin counts as secure). HttpOnly: page scripts never see it.
 */
export const SAML_LINK_BINDING_COOKIE = "checkstack_saml_link";

/** Path both `/saml/login` and `/saml/acs` share. */
const SAML_COOKIE_PATH = "/api/auth-saml/saml";

/** How long the binding lives (the link intent's own lifetime). */
const SAML_LINK_BINDING_MAX_AGE_SECONDS = 10 * 60;

/**
 * The Connect binding plus the ID of the AuthnRequest `/saml/login` sent for
 * it: the ACS accepts only an assertion that answers THAT request.
 */
export interface SamlLinkBinding {
  binding: string;
  requestId: string;
}

/** `Set-Cookie` value carrying the Connect binding to the ACS. */
export const samlLinkBindingCookieHeader = ({
  link,
  maxAgeSeconds = SAML_LINK_BINDING_MAX_AGE_SECONDS,
}: {
  /** Undefined clears the cookie. */
  link: SamlLinkBinding | undefined;
  maxAgeSeconds?: number;
}): string =>
  [
    `${SAML_LINK_BINDING_COOKIE}=${link ? `${link.binding}.${link.requestId}` : ""}`,
    `Path=${SAML_COOKIE_PATH}`,
    "HttpOnly",
    "Secure",
    "SameSite=None",
    `Max-Age=${maxAgeSeconds}`,
  ].join("; ");

/** `Set-Cookie` value that removes the binding (it is single-use). */
export const clearSamlLinkBindingCookieHeader = (): string =>
  samlLinkBindingCookieHeader({ link: undefined, maxAgeSeconds: 0 });

/**
 * The ACS response with the binding cookie cleared: every ACS answer (signed
 * in, linked, refused or failed) spends the binding, so it is single use.
 */
export const withSamlLinkBindingCleared = ({
  response,
}: {
  response: Response;
}): Response => {
  const headers = new Headers(response.headers);
  headers.append("Set-Cookie", clearSamlLinkBindingCookieHeader());
  return new Response(response.body, { status: response.status, headers });
};

/** The Connect binding from a `Cookie` request header, if present. */
export const readSamlLinkBinding = ({
  cookieHeader,
}: {
  cookieHeader: string | null | undefined;
}): SamlLinkBinding | undefined => {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== SAML_LINK_BINDING_COOKIE) continue;
    // `<binding>.<requestId>`: a base64url binding and a SAML request ID
    // (samlify issues `_` + a UUID); anything else is not ours.
    const match = /^([\w-]{20,200})\.([\w-]{1,200})$/.exec(part.slice(eq + 1).trim());
    if (match?.[1] && match[2]) return { binding: match[1], requestId: match[2] };
  }
  return undefined;
};

/**
 * Which AuthnRequest a login response answers, read from the decoded SAML
 * response (`parseLoginResponse(...).samlContent`, the signature-checked and,
 * if needed, decrypted document): how many assertions it holds, the
 * `InResponseTo` of every `SubjectConfirmationData` in them (inside the
 * signed assertion), and the Response element's own `InResponseTo`.
 */
export interface LoginResponseRequestIds {
  assertions: number;
  subjectInResponseTo: string[];
  responseInResponseTo: string | undefined;
}

const toStrings = (value: unknown): string[] => {
  if (typeof value === "string") return value === "" ? [] : [value];
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string" && v !== "");
  }
  return [];
};

export const readLoginResponseRequestIds = ({
  samlContent,
}: {
  samlContent: string;
}): LoginResponseRequestIds => {
  const found = samlify.Extractor.extract(samlContent, [
    {
      key: "assertions",
      localPath: ["Response", "Assertion"],
      attributes: [],
      context: true,
    },
    {
      key: "subjectInResponseTo",
      localPath: [
        "Response",
        "Assertion",
        "Subject",
        "SubjectConfirmation",
        "SubjectConfirmationData",
      ],
      attributes: ["InResponseTo"],
    },
    {
      key: "responseInResponseTo",
      localPath: ["Response"],
      attributes: ["InResponseTo"],
    },
  ]);
  const assertions: unknown = found.assertions;
  return {
    assertions: Array.isArray(assertions)
      ? assertions.length
      : typeof assertions === "string"
        ? 1
        : 0,
    subjectInResponseTo: toStrings(found.subjectInResponseTo),
    responseInResponseTo: toStrings(found.responseInResponseTo)[0],
  };
};

/**
 * PURE: whether a login response answers exactly the AuthnRequest `requestId`.
 * A Connect accepts only such a response, so an assertion obtained for any
 * other request (or IdP-initiated, which has no `InResponseTo`) cannot
 * complete someone else's Connect. Exactly one assertion; every
 * `SubjectConfirmationData` in it carries the ID; the Response, when it names
 * one, names the same.
 */
export const answersAuthnRequest = ({
  found,
  requestId,
}: {
  found: LoginResponseRequestIds;
  requestId: string;
}): boolean =>
  found.assertions === 1 &&
  found.subjectInResponseTo.length > 0 &&
  found.subjectInResponseTo.every((id) => id === requestId) &&
  (found.responseInResponseTo === undefined ||
    found.responseInResponseTo === requestId);

/**
 * What the ACS does with the link part of an assertion: an ordinary sign-in
 * (no Connect), a Connect with its browser binding, or a refusal because the
 * RelayState names a Connect but this browser does not hold the binding (the
 * assertion was delivered to a browser that did not start the Connect, e.g. a
 * forwarded `/saml/login?linkIntent=` link or IdP-initiated SSO). Pure.
 */
export const resolveAcsLinkIntent = ({
  relayStateToken,
  link,
  responseAnswers,
}: {
  relayStateToken: string | undefined;
  link: SamlLinkBinding | undefined;
  /** Whether the response answers a given AuthnRequest ID. */
  responseAnswers: (requestId: string) => boolean;
}):
  | { kind: "sign-in" }
  | { kind: "connect"; token: string; binding: string }
  | { kind: "refuse"; reason: "browser" | "request" } => {
  if (!relayStateToken) return { kind: "sign-in" };
  if (!link) return { kind: "refuse", reason: "browser" };
  // N6: only the assertion the IdP issued for THIS browser's AuthnRequest.
  if (!responseAnswers(link.requestId)) return { kind: "refuse", reason: "request" };
  return { kind: "connect", token: relayStateToken, binding: link.binding };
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

/** The method every web browser sign-in uses (SAML profiles, 4.1.4.2). */
const BEARER_METHOD = "urn:oasis:names:tc:SAML:2.0:cm:bearer";

/** The `InResponseTo` of every subject confirmation in a verified assertion ("" for none). */
export const assertionInResponseTo = ({
  assertionXml,
}: {
  assertionXml: string;
}): string[] =>
  subjectConfirmations({ assertionXml }).map(
    (confirmation) => confirmation.inResponseTo ?? "",
  );

interface SubjectConfirmation {
  method: string | undefined;
  recipient: string | undefined;
  notOnOrAfter: string | undefined;
  inResponseTo: string | undefined;
}

const subjectConfirmations = ({
  assertionXml,
}: {
  assertionXml: string;
}): SubjectConfirmation[] => {
  const { confirmations } = samlify.Extractor.extract(assertionXml, [
    {
      key: "confirmations",
      localPath: ["Assertion", "Subject", "SubjectConfirmation"],
      attributes: [],
      context: true,
    },
  ]);
  return toStrings(confirmations).map((xml) => {
    const dataPath = ["SubjectConfirmation", "SubjectConfirmationData"];
    const found = samlify.Extractor.extract(xml, [
      { key: "method", localPath: ["SubjectConfirmation"], attributes: ["Method"] },
      { key: "recipient", localPath: dataPath, attributes: ["Recipient"] },
      { key: "notOnOrAfter", localPath: dataPath, attributes: ["NotOnOrAfter"] },
      { key: "inResponseTo", localPath: dataPath, attributes: ["InResponseTo"] },
    ]);
    return {
      method: toStrings(found.method)[0],
      recipient: toStrings(found.recipient)[0],
      notOnOrAfter: toStrings(found.notOnOrAfter)[0],
      inResponseTo: toStrings(found.inResponseTo)[0],
    };
  });
};

/**
 * Whether an assertion was issued for THIS service provider and this endpoint.
 *
 * samlify checks the signature, the issuer and the validity window, but not for
 * whom the assertion was issued. An identity provider signs assertions for all
 * of its applications with the same key, so without this check an assertion for
 * any other application would sign its holder in here. SAML 2.0 (profiles,
 * 4.1.4.3) requires both:
 *
 * - every `AudienceRestriction` names our entity ID, and there is at least one;
 * - a bearer `SubjectConfirmation` names our ACS URL as `Recipient` and has a
 *   `NotOnOrAfter` that is still ahead.
 *
 * `assertionXml` must be the signature-verified assertion. Returns the reason
 * for the log, or undefined when the assertion is addressed to us.
 */
export const assertionAddressProblem = ({
  assertionXml,
  responseXml,
  spEntityId,
  acsUrl,
  now = new Date(),
}: {
  assertionXml: string;
  /** The whole response, for its (unsigned) `Destination`. */
  responseXml: string;
  spEntityId: string;
  acsUrl: string;
  now?: Date;
}): string | undefined => {
  const { restrictions } = samlify.Extractor.extract(assertionXml, [
    {
      key: "restrictions",
      localPath: ["Assertion", "Conditions", "AudienceRestriction"],
      attributes: [],
      context: true,
    },
  ]);
  const audiences = toStrings(restrictions).map((xml) => {
    const { audience } = samlify.Extractor.extract(xml, [
      {
        key: "audience",
        localPath: ["AudienceRestriction", "Audience"],
        attributes: [],
      },
    ]);
    return toStrings(audience).map((value) => value.trim());
  });
  if (audiences.length === 0) {
    return "the assertion names no audience";
  }
  if (!audiences.every((allowed) => allowed.includes(spEntityId))) {
    return `the assertion is for the audience ${audiences.flat().join(", ")}, not for ${spEntityId}`;
  }

  const bearer = subjectConfirmations({ assertionXml }).filter(
    (confirmation) => confirmation.method === BEARER_METHOD,
  );
  if (bearer.length === 0) return "the assertion has no bearer confirmation";
  const forUs = bearer.filter((confirmation) => confirmation.recipient === acsUrl);
  if (forUs.length === 0) {
    return `the assertion is for the recipient ${bearer.map((c) => c.recipient ?? "(none)").join(", ")}, not for ${acsUrl}`;
  }
  const isCurrent = forUs.some((confirmation) => {
    const until = parseDate(confirmation.notOnOrAfter);
    return until !== undefined && until.getTime() + SAML_CLOCK_DRIFT_MS > now.getTime();
  });
  if (!isCurrent) return "the assertion's confirmation has expired";

  const { destination } = samlify.Extractor.extract(responseXml, [
    { key: "destination", localPath: ["Response"], attributes: ["Destination"] },
  ]);
  const [sentTo] = toStrings(destination);
  if (sentTo !== undefined && sentTo !== acsUrl) {
    return `the response is for the destination ${sentTo}, not for ${acsUrl}`;
  }
  return undefined;
};

/**
 * How far the identity provider's clock may differ from ours. samlify adds the
 * first value to `NotBefore` and the second to `NotOnOrAfter`.
 */
export const SAML_CLOCK_DRIFT_MS = 60_000;
export const SAML_CLOCK_DRIFTS: [number, number] = [-SAML_CLOCK_DRIFT_MS, SAML_CLOCK_DRIFT_MS];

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
    // samlify answers `[]` for an assertion without an AuthnStatement and one
    // record per statement when there are several.
    sessionIndex: z
      .preprocess(
        (value) => (Array.isArray(value) ? value[0] : value),
        z
          .object({
            authnInstant: z.string().optional(),
            sessionNotOnOrAfter: z.string().optional(),
            sessionIndex: z.string().optional(),
          })
          .partial()
          .optional(),
      )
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
  // Blocked for as long as the assertion is accepted, clock drift included.
  const expiresAt = new Date(
    Math.max(validUntil.getTime() + SAML_CLOCK_DRIFT_MS, minimum),
  );

  return { id, expiresAt };
};

/** Timeout for fetching IdP metadata from its URL. */
export const IDP_METADATA_FETCH_TIMEOUT_MS = 10_000;
/** How long fetched IdP metadata is reused before it is fetched again. */
export const IDP_METADATA_CACHE_TTL_MS = 60 * 60 * 1000;

/**
 * Whether `xml` is identity provider metadata a sign-in can use: samlify can
 * read it, it names the provider and it offers a sign-on address. An endpoint
 * that answers 200 with a login or maintenance page does not pass.
 */
export const isUsableIdpMetadata = ({ xml }: { xml: string }): boolean => {
  try {
    const { entityMeta } = samlify.IdentityProvider({ metadata: xml });
    const signOn: unknown = entityMeta.getSingleSignOnService("redirect");
    const hasSignOn =
      typeof signOn === "string"
        ? signOn !== ""
        : typeof signOn === "object" && signOn !== null && Object.keys(signOn).length > 0;
    return Boolean(entityMeta.getEntityID()) && hasSignOn;
  } catch {
    return false;
  }
};

/** The cache key of one metadata URL. */
export const idpMetadataCacheKey = ({ url }: { url: string }): string =>
  `idp-metadata:${createHash("sha256").update(url).digest("hex")}`;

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
  fetchImpl = boundedFetch,
  timeoutMs = IDP_METADATA_FETCH_TIMEOUT_MS,
  ttlMs = IDP_METADATA_CACHE_TTL_MS,
}: {
  url: string;
  cache: MetadataCache | undefined;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  ttlMs?: number;
}): Promise<string> => {
  const key = idpMetadataCacheKey({ url });
  const cached = await cache?.get<string>(key).catch(() => {});
  if (typeof cached === "string" && isUsableIdpMetadata({ xml: cached })) {
    return cached;
  }

  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch IdP metadata: ${response.status}`);
  }
  const xml = await response.text();
  // Only a usable document is kept: one bad answer from the identity provider
  // would otherwise block every sign-in until the cached copy expires.
  if (isUsableIdpMetadata({ xml })) await cache?.set(key, xml, ttlMs).catch(() => {});
  return xml;
};
