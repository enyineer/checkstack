/**
 * OpenID Connect sign-in that proves a personal channel address
 * (`NotificationStrategy.personal.login`): discovery probe, authorization code
 * with PKCE (S256), back-channel token exchange and ID-token checks (signature
 * against `jwks_uri`, `iss`, `aud`, `exp`, `nonce`). No token is stored.
 *
 * Every outbound call goes through the user-supplied-URL egress guard
 * (`createWebhookFetch`): the discovery URL is admin-configured. The JWKS is
 * cached in the shared platform cache, so every pod verifies with the same keys
 * without refetching on each sign-in.
 */
import { type PersonalLoginSpec } from "@checkstack/notification-backend-api";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  createLocalJWKSet,
  errors as joseErrors,
  jwtVerify,
  type JSONWebKeySet,
} from "jose";
import { extractErrorMessage } from "@checkstack/common";

/**
 * A strategy's login spec with the client resolved: a static client as
 * configured, or (CIMD) the URL of the metadata document Checkstack serves.
 */
export type ResolvedLoginSpec = Omit<PersonalLoginSpec<unknown>, "client"> & {
  clientId: string;
  clientSecret?: string;
};

/** Resolve the client of a login spec (`metadataDocumentUrl` for CIMD). */
export function resolveLoginSpec({
  spec,
  metadataDocumentUrl,
}: {
  spec: PersonalLoginSpec<unknown>;
  metadataDocumentUrl: string;
}): ResolvedLoginSpec {
  const { client, ...rest } = spec;
  return client.type === "static"
    ? {
        ...rest,
        clientId: client.clientId,
        ...(client.clientSecret ? { clientSecret: client.clientSecret } : {}),
      }
    : { ...rest, clientId: metadataDocumentUrl };
}

/**
 * The OAuth Client ID Metadata Document Checkstack serves for CIMD: a public
 * client (no secret), so PKCE alone binds the code to the sign-in.
 */
export function buildClientMetadataDocument({
  clientId,
  redirectUri,
  scopes,
}: {
  clientId: string;
  redirectUri: string;
  scopes: string[];
}): Record<string, unknown> {
  return {
    client_id: clientId,
    client_name: "Checkstack",
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: scopes.join(" "),
  };
}

/** The parts of the OpenID discovery document a sign-in needs. */
export const OidcDiscoverySchema = z.object({
  issuer: z.string().min(1),
  authorization_endpoint: z.string().url(),
  token_endpoint: z.string().url(),
  jwks_uri: z.string().url(),
  revocation_endpoint: z.string().url().optional(),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
  code_challenge_methods_supported: z.array(z.string()).optional(),
});
export type OidcDiscovery = z.infer<typeof OidcDiscoverySchema>;

export type OidcProbe = "oauth-server" | "no-oauth-server" | "unreachable";

/** Shared-cache seam for the JWKS (`CacheProvider` get/set). */
export interface JwksCache {
  get: (args: { key: string }) => Promise<unknown>;
  set: (args: { key: string; value: unknown; ttlMs: number }) => Promise<void>;
}

export const JWKS_CACHE_TTL_MS = 10 * 60_000;

/**
 * Fetch and parse the discovery document. `revocation_endpoint` means the
 * OAuth server is on (static clients or CIMD); `authorization_endpoint` is
 * always advertised, so it is not evidence.
 */
export async function fetchDiscovery({
  discoveryUrl,
  fetchFn,
}: {
  discoveryUrl: string;
  fetchFn: typeof fetch;
}): Promise<{ probe: OidcProbe; discovery?: OidcDiscovery; error?: string }> {
  let response: Response;
  try {
    response = await fetchFn(discoveryUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    return { probe: "unreachable", error: extractErrorMessage(error) };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return {
      probe: "unreachable",
      error: `Discovery document answered HTTP ${response.status}`,
    };
  }
  const parsed = OidcDiscoverySchema.safeParse(await response.json().catch(() => {}));
  if (!parsed.success) {
    return { probe: "unreachable", error: "The discovery document is not valid OpenID metadata" };
  }
  return {
    probe: parsed.data.revocation_endpoint ? "oauth-server" : "no-oauth-server",
    discovery: parsed.data,
  };
}

/** A PKCE verifier and its S256 challenge. */
export function createPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function randomToken(): string {
  return randomBytes(24).toString("base64url");
}

export function buildAuthorizeUrl({
  discovery,
  clientId,
  redirectUri,
  scopes,
  state,
  nonce,
  codeChallenge,
}: {
  discovery: OidcDiscovery;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  const url = new URL(discovery.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

const TokenResponseSchema = z.object({ id_token: z.string().min(1) });

export class SignInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignInError";
  }
}

async function loadJwks({
  discovery,
  fetchFn,
  cache,
}: {
  discovery: OidcDiscovery;
  fetchFn: typeof fetch;
  cache: JwksCache;
}): Promise<JSONWebKeySet> {
  const key = `jwks:${discovery.jwks_uri}`;
  const cached = await cache.get({ key });
  if (cached && typeof cached === "object" && Array.isArray((cached as JSONWebKeySet).keys)) {
    return cached as JSONWebKeySet;
  }
  return fetchJwks({ discovery, fetchFn, cache });
}

async function fetchJwks({
  discovery,
  fetchFn,
  cache,
}: {
  discovery: OidcDiscovery;
  fetchFn: typeof fetch;
  cache: JwksCache;
}): Promise<JSONWebKeySet> {
  const response = await fetchFn(discovery.jwks_uri, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new SignInError(`The key set answered HTTP ${response.status}`);
  }
  const body = (await response.json()) as unknown;
  const parsed = z
    .object({ keys: z.array(z.record(z.string(), z.unknown())) })
    .safeParse(body);
  if (!parsed.success) throw new SignInError("The key set is not a JWKS document");
  const jwks = parsed.data as JSONWebKeySet;
  await cache.set({
    key: `jwks:${discovery.jwks_uri}`,
    value: jwks,
    ttlMs: JWKS_CACHE_TTL_MS,
  });
  return jwks;
}

/**
 * Exchange the authorization code (with the PKCE verifier, back channel) and
 * verify the ID token. Returns the verified claims.
 */
export async function exchangeAndVerify({
  discovery,
  spec,
  code,
  codeVerifier,
  redirectUri,
  nonce,
  fetchFn,
  cache,
  now = new Date(),
}: {
  discovery: OidcDiscovery;
  spec: Pick<ResolvedLoginSpec, "clientId" | "clientSecret" | "audiences" | "nonce">;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  nonce: string;
  fetchFn: typeof fetch;
  cache: JwksCache;
  now?: Date;
}): Promise<Record<string, unknown>> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
    client_id: spec.clientId,
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };
  if (spec.clientSecret) {
    const methods = discovery.token_endpoint_auth_methods_supported;
    if (methods && !methods.includes("client_secret_post") && methods.includes("client_secret_basic")) {
      headers.Authorization = `Basic ${Buffer.from(
        `${encodeURIComponent(spec.clientId)}:${encodeURIComponent(spec.clientSecret)}`,
      ).toString("base64")}`;
    } else {
      body.set("client_secret", spec.clientSecret);
    }
  }
  let response: Response;
  try {
    response = await fetchFn(discovery.token_endpoint, {
      method: "POST",
      headers,
      body: body.toString(),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new SignInError(`The token endpoint could not be reached: ${extractErrorMessage(error)}`);
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const text = body.slice(0, 300);
    throw new SignInError(`The token exchange failed (HTTP ${response.status}) ${text}`.trim());
  }
  const tokens = TokenResponseSchema.safeParse(await response.json().catch(() => {}));
  if (!tokens.success) throw new SignInError("The token response has no ID token");

  const verifyWith = async (jwks: JSONWebKeySet) =>
    jwtVerify(tokens.data.id_token, createLocalJWKSet(jwks), {
      issuer: discovery.issuer,
      audience: spec.audiences && spec.audiences.length > 0 ? spec.audiences : [spec.clientId],
      currentDate: now,
      requiredClaims: ["exp", "sub"],
    });

  let verified: Awaited<ReturnType<typeof verifyWith>>;
  try {
    try {
      verified = await verifyWith(await loadJwks({ discovery, fetchFn, cache }));
    } catch (error) {
      // A rotated signing key is not in the cached set yet: refetch once.
      if (!(error instanceof joseErrors.JWKSNoMatchingKey)) throw error;
      verified = await verifyWith(await fetchJwks({ discovery, fetchFn, cache }));
    }
  } catch (error) {
    if (error instanceof SignInError) throw error;
    throw new SignInError(`The ID token did not verify: ${extractErrorMessage(error)}`);
  }
  const claims = verified.payload as Record<string, unknown>;
  const nonceRule = spec.nonce ?? "required";
  if (claims.nonce === undefined ? nonceRule === "required" : claims.nonce !== nonce) {
    throw new SignInError("The ID token does not carry this sign-in's nonce");
  }
  return claims;
}
