import { describe, it, expect, beforeAll } from "bun:test";
import { SignJWT, exportJWK, generateKeyPair, importJWK, type JWK } from "jose";
import {
  INTERNAL_JWT_ISSUER,
  createJwtService,
  isInternalTokenClaims,
  type JwtKeySource,
  type JwtService,
} from "./jwt-core";

/**
 * Guard: internal token verification (the `authenticate` service-token path)
 * must accept only Checkstack-internal tokens. A token that names an audience
 * was minted FOR something (an OAuth access token, an ID token) and must never
 * become a service or user principal here, even when it is signed by a key in
 * our JWKS.
 */
describe("internal JWT verification", () => {
  const kid = "test-kid";
  let signingKey: Awaited<ReturnType<typeof importJWK>>;
  let service: JwtService;

  const signRaw = async ({
    claims,
    configure,
  }: {
    claims: Record<string, unknown>;
    configure?: (jwt: SignJWT) => SignJWT;
  }): Promise<string> => {
    const base = new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid })
      .setIssuedAt()
      .setExpirationTime("5m");
    return (configure ? configure(base) : base).sign(signingKey);
  };

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256", {
      extractable: true,
    });
    signingKey = privateKey;
    const publicJwk: JWK = { ...(await exportJWK(publicKey)), kid, alg: "RS256" };
    const keys: JwtKeySource = {
      getSigningKey: async () => ({ kid, key: privateKey }),
      getPublicJWKS: async () => ({ keys: [publicJwk] }),
    };
    service = createJwtService({ keys });
  });

  it("round-trips a token it signed and stamps the internal issuer", async () => {
    const token = await service.sign({ service: "catalog" }, "5m");
    const payload = await service.verify(token);
    expect(payload?.service).toBe("catalog");
    expect(payload?.iss).toBe(INTERNAL_JWT_ISSUER);
    expect(payload?.aud).toBeUndefined();
  });

  it("never lets a caller choose the audience or issuer when signing", async () => {
    const token = await service.sign({
      service: "catalog",
      aud: "someone-else",
      iss: "elsewhere",
    });
    const payload = await service.verify(token);
    expect(payload?.iss).toBe(INTERNAL_JWT_ISSUER);
    expect(payload?.aud).toBeUndefined();
  });

  it("accepts a legacy internal token without an issuer (minted before the upgrade)", async () => {
    const token = await signRaw({ claims: { service: "catalog" } });
    expect((await service.verify(token))?.service).toBe("catalog");
  });

  it("rejects a token carrying an audience, even signed by our key", async () => {
    const token = await signRaw({
      claims: { service: "catalog" },
      configure: (jwt) => jwt.setAudience("https://mcp.example.com"),
    });
    expect(await service.verify(token)).toBeUndefined();
  });

  it("rejects a token carrying an array audience", async () => {
    const token = await signRaw({
      claims: { userPrincipal: "user-1" },
      configure: (jwt) =>
        jwt.setIssuer(INTERNAL_JWT_ISSUER).setAudience(["a", "b"]),
    });
    expect(await service.verify(token)).toBeUndefined();
  });

  it("rejects a token from a foreign issuer", async () => {
    const token = await signRaw({
      claims: { service: "catalog" },
      configure: (jwt) => jwt.setIssuer("https://backstage.example.com"),
    });
    expect(await service.verify(token)).toBeUndefined();
  });

  it("rejects a token without an expiry", async () => {
    const token = await new SignJWT({ service: "catalog" })
      .setProtectedHeader({ alg: "RS256", kid })
      .sign(signingKey);
    expect(await service.verify(token)).toBeUndefined();
  });

  it("rejects a token signed by a key outside the JWKS", async () => {
    const { privateKey } = await generateKeyPair("RS256");
    const token = await new SignJWT({ service: "catalog" })
      .setProtectedHeader({ alg: "RS256", kid })
      .setExpirationTime("5m")
      .sign(privateKey);
    expect(await service.verify(token)).toBeUndefined();
  });

  it("classifies claims without crypto", () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    expect(isInternalTokenClaims({ payload: { exp } })).toBe(true);
    expect(
      isInternalTokenClaims({ payload: { exp, iss: INTERNAL_JWT_ISSUER } }),
    ).toBe(true);
    expect(isInternalTokenClaims({ payload: { exp, aud: "x" } })).toBe(false);
    expect(isInternalTokenClaims({ payload: { exp, aud: [] } })).toBe(false);
    expect(isInternalTokenClaims({ payload: { exp, iss: "other" } })).toBe(
      false,
    );
    expect(isInternalTokenClaims({ payload: {} })).toBe(false);
  });
});
