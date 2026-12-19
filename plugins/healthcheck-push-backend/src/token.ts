import { createHash, randomBytes } from "node:crypto";
import { isPushTokenShape } from "@checkstack/healthcheck-push-common";

/** Bytes of randomness in a token: 128 bits. */
const TOKEN_BYTES = 16;

/** A freshly minted token and the only form of it that is ever stored. */
export interface MintedPushToken {
  /** The secret. Shown to the user ONCE; never persisted. */
  token: string;
  /** SHA-256 hex of the token: what the database stores. */
  tokenHash: string;
}

/** SHA-256 hex digest of a token (the stored, indexed lookup key). */
export function hashPushToken({ token }: { token: string }): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Mint a push token: 128 random bits as 22 base64url characters. The shape is
 * what the ping handler checks BEFORE touching the database, so a malformed
 * path never costs a query.
 */
export function mintPushToken(): MintedPushToken {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  if (!isPushTokenShape(token)) {
    // 16 bytes always encode to 22 base64url characters; guard the invariant.
    throw new Error("Minted push token has an unexpected shape.");
  }
  return { token, tokenHash: hashPushToken({ token }) };
}
