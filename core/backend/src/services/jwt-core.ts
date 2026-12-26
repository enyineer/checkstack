import {
  SignJWT,
  jwtVerify,
  importJWK,
  decodeProtectedHeader,
  type JWK,
  type JWTPayload,
} from "jose";

/**
 * Issuer stamped on every token the platform mints for its own internal use
 * (service-to-service, app-principal and user-principal tokens).
 */
export const INTERNAL_JWT_ISSUER = "checkstack:internal";

type SigningKey = Awaited<ReturnType<typeof importJWK>>;

/** The key material the JWT service needs; the keystore provides it. */
export interface JwtKeySource {
  getSigningKey(): Promise<{ kid: string; key: SigningKey }>;
  getPublicJWKS(opts?: { forceRefresh?: boolean }): Promise<{ keys: JWK[] }>;
}

export interface JwtService {
  /** Sign a payload for Checkstack-internal use. */
  sign(payload: Record<string, unknown>, expiresIn?: string): Promise<string>;
  /** Verify an internal token; `undefined` when it is not one. */
  verify(token: string): Promise<JWTPayload | undefined>;
}

/**
 * Whether verified claims belong to a Checkstack-internal token.
 *
 * Internal tokens never carry an audience: a token minted FOR someone (an
 * OAuth access token, an ID token, a token another system signed with a key
 * that ended up in our JWKS) names its audience, and must never be accepted as
 * a service or principal token here. The issuer, when present, must be ours.
 * Tokens minted before the issuer was stamped carry none and stay valid until
 * they expire (at most an hour), so a rolling deploy breaks nothing.
 */
export function isInternalTokenClaims({
  payload,
}: {
  payload: JWTPayload;
}): boolean {
  if (payload.aud !== undefined) return false;
  if (payload.iss !== undefined && payload.iss !== INTERNAL_JWT_ISSUER) {
    return false;
  }
  return typeof payload.exp === "number";
}

/**
 * Build the internal JWT service over a key source. Kept apart from the
 * DB-backed keystore so the claim checks are testable with real crypto.
 */
export function createJwtService({ keys }: { keys: JwtKeySource }): JwtService {
  return {
    sign: async (payload, expiresIn = "1h") => {
      const { kid, key } = await keys.getSigningKey();
      // Callers never choose the audience or issuer of an internal token.
      const { aud: _aud, iss: _iss, ...claims } = payload;
      return await new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid })
        .setIssuer(INTERNAL_JWT_ISSUER)
        .setIssuedAt()
        .setExpirationTime(expiresIn)
        .sign(key);
    },

    verify: async (token) => {
      try {
        const headerKid = decodeProtectedHeader(token).kid;
        let { keys: jwks } = await keys.getPublicJWKS();
        // The token's signing key may have been minted on another pod after
        // this pod last cached the JWKS. If its kid is absent from the cached
        // set, force ONE refresh before giving up, so a freshly-rotated key is
        // never spuriously rejected (the cache is otherwise TTL-bounded).
        if (headerKid && !jwks.some((k) => k.kid === headerKid)) {
          const refreshed = await keys.getPublicJWKS({ forceRefresh: true });
          jwks = refreshed.keys;
        }

        const getKey = async (protectedHeader: { kid?: string }) => {
          const kid = protectedHeader.kid;
          if (!kid) throw new Error("Missing kid in header");
          const jwk = jwks.find((k) => k.kid === kid);
          if (!jwk) throw new Error(`Key with kid ${kid} not found`);
          return importJWK(jwk, "RS256");
        };

        const { payload } = await jwtVerify(token, getKey, {
          algorithms: ["RS256"],
          requiredClaims: ["exp"],
        });
        return isInternalTokenClaims({ payload }) ? payload : undefined;
      } catch {
        return;
      }
    },
  };
}
