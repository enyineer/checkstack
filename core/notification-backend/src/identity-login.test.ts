import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import {
  buildAuthorizeUrl,
  createPkce,
  exchangeAndVerify,
  fetchDiscovery,
  SignInError,
  type JwksCache,
  type OidcDiscovery,
} from "./identity-login";

const ISSUER = "https://backstage.example/api/auth";
const discovery: OidcDiscovery = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/v1/authorize`,
  token_endpoint: `${ISSUER}/v1/token`,
  jwks_uri: `${ISSUER}/.well-known/jwks.json`,
  revocation_endpoint: `${ISSUER}/v1/revoke`,
  token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
};

function memoryCache(): JwksCache & { store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return {
    store,
    get: async ({ key }) => store.get(key),
    set: async ({ key, value }) => {
      store.set(key, value);
    },
  };
}

async function signer() {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256" };
  const sign = (claims: Record<string, unknown>, options: { aud?: string; exp?: string; iss?: string } = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256", kid: "k1" })
      .setIssuer(options.iss ?? ISSUER)
      .setAudience(options.aud ?? "backstage")
      .setSubject(String(claims.sub ?? "user:default/jane"))
      .setIssuedAt()
      .setExpirationTime(options.exp ?? "1h")
      .sign(privateKey);
  return { jwks: { keys: [jwk] }, sign };
}

function fakeFetch({
  idToken,
  jwks,
  seen,
}: {
  idToken: string;
  jwks: unknown;
  seen?: Array<{ url: string; init?: RequestInit }>;
}): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen?.push({ url, init });
    if (url === discovery.token_endpoint) {
      return Response.json({ id_token: idToken, access_token: idToken });
    }
    if (url === discovery.jwks_uri) return Response.json(jwks);
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
}

const backstageSpec = {
  clientId: "checkstack",
  clientSecret: "s3cret",
  audiences: ["checkstack", "backstage"],
  nonce: "if-present" as const,
};

describe("fetchDiscovery", () => {
  it("treats revocation_endpoint as the OAuth server being on", async () => {
    const fetchFn = (async () => Response.json(discovery)) as unknown as typeof fetch;
    expect((await fetchDiscovery({ discoveryUrl: "x", fetchFn })).probe).toBe("oauth-server");
    const without = { ...discovery, revocation_endpoint: undefined };
    const fetchWithout = (async () => Response.json(without)) as unknown as typeof fetch;
    expect((await fetchDiscovery({ discoveryUrl: "x", fetchFn: fetchWithout })).probe).toBe(
      "no-oauth-server",
    );
  });

  it("reports an unreachable or invalid document", async () => {
    const failing = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    expect((await fetchDiscovery({ discoveryUrl: "x", fetchFn: failing })).probe).toBe("unreachable");
    const html = (async () => new Response("<html/>")) as unknown as typeof fetch;
    expect((await fetchDiscovery({ discoveryUrl: "x", fetchFn: html })).probe).toBe("unreachable");
  });
});

describe("buildAuthorizeUrl / createPkce", () => {
  it("sends an S256 PKCE challenge, state and nonce", () => {
    const pkce = createPkce();
    expect(pkce.challenge).toBe(createHash("sha256").update(pkce.verifier).digest("base64url"));
    const url = new URL(
      buildAuthorizeUrl({
        discovery,
        clientId: "checkstack",
        redirectUri: "https://cs.example/api/notification/identity/callback",
        scopes: ["openid"],
        state: "st",
        nonce: "nn",
        codeChallenge: pkce.challenge,
      }),
    );
    expect(url.origin + url.pathname).toBe(discovery.authorization_endpoint);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(pkce.challenge);
    expect(url.searchParams.get("state")).toBe("st");
    expect(url.searchParams.get("nonce")).toBe("nn");
    expect(url.searchParams.get("response_type")).toBe("code");
  });
});

describe("exchangeAndVerify", () => {
  it("verifies a Backstage-shaped ID token (fixed audience, no nonce) and caches the keys", async () => {
    const { jwks, sign } = await signer();
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const cache = memoryCache();
    const claims = await exchangeAndVerify({
      discovery,
      spec: backstageSpec,
      code: "c",
      codeVerifier: "v",
      redirectUri: "https://cs.example/cb",
      nonce: "nn",
      fetchFn: fakeFetch({ idToken: await sign({ sub: "user:default/jane" }), jwks, seen }),
      cache,
    });
    expect(claims.sub).toBe("user:default/jane");
    const tokenCall = seen.find((call) => call.url === discovery.token_endpoint);
    const sent = new URLSearchParams(String(tokenCall?.init?.body));
    expect(sent.get("code_verifier")).toBe("v");
    expect(sent.get("client_secret")).toBe("s3cret");
    expect(cache.store.has(`jwks:${discovery.jwks_uri}`)).toBe(true);
  });

  it("rejects a foreign issuer, a foreign audience and an expired token", async () => {
    const { jwks, sign } = await signer();
    const run = async (idToken: string) =>
      exchangeAndVerify({
        discovery,
        spec: backstageSpec,
        code: "c",
        codeVerifier: "v",
        redirectUri: "r",
        nonce: "nn",
        fetchFn: fakeFetch({ idToken, jwks }),
        cache: memoryCache(),
      });
    await expect(run(await sign({}, { iss: "https://evil.example" }))).rejects.toBeInstanceOf(SignInError);
    await expect(run(await sign({}, { aud: "someone-else" }))).rejects.toBeInstanceOf(SignInError);
    await expect(run(await sign({}, { exp: "-1m" }))).rejects.toBeInstanceOf(SignInError);
  });

  it("requires the nonce by default and rejects a mismatching one", async () => {
    const { jwks, sign } = await signer();
    const strict = { clientId: "checkstack", audiences: ["backstage"] };
    const run = async (idToken: string, spec: typeof strict & { nonce?: "required" | "if-present" }) =>
      exchangeAndVerify({
        discovery,
        spec,
        code: "c",
        codeVerifier: "v",
        redirectUri: "r",
        nonce: "nn",
        fetchFn: fakeFetch({ idToken, jwks }),
        cache: memoryCache(),
      });
    await expect(run(await sign({}), strict)).rejects.toThrow(/nonce/);
    await expect(run(await sign({ nonce: "other" }), { ...strict, nonce: "if-present" })).rejects.toThrow(/nonce/);
    expect((await run(await sign({ nonce: "nn" }), strict)).sub).toBe("user:default/jane");
  });

  it("refetches the key set once when the signing key rotated", async () => {
    const old = await signer();
    const rotated = await signer();
    const cache = memoryCache();
    cache.store.set(`jwks:${discovery.jwks_uri}`, {
      keys: [{ ...old.jwks.keys[0], kid: "old" }],
    });
    const claims = await exchangeAndVerify({
      discovery,
      spec: backstageSpec,
      code: "c",
      codeVerifier: "v",
      redirectUri: "r",
      nonce: "nn",
      fetchFn: fakeFetch({ idToken: await rotated.sign({}), jwks: rotated.jwks }),
      cache,
    });
    expect(claims.sub).toBe("user:default/jane");
  });
});
