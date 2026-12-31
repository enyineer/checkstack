import { describe, expect, it } from "bun:test";
import { isPushTokenShape } from "@checkstack/healthcheck-push-common";
import { hashPushToken, mintPushToken } from "./token";

describe("mintPushToken", () => {
  it("mints 128 random bits as 22 base64url characters", () => {
    const { token } = mintPushToken();
    expect(token).toHaveLength(22);
    expect(isPushTokenShape(token)).toBe(true);
    expect(Buffer.from(token, "base64url")).toHaveLength(16);
  });

  it("never repeats", () => {
    const tokens = new Set(Array.from({ length: 500 }, () => mintPushToken().token));
    expect(tokens.size).toBe(500);
  });

  it("returns the SHA-256 hex of the token and nothing that contains the token", () => {
    const minted = mintPushToken();
    expect(minted.tokenHash).toBe(hashPushToken({ token: minted.token }));
    expect(minted.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(minted.tokenHash).not.toContain(minted.token);
    // The storable half is the hash alone.
    expect(Object.keys(minted).toSorted()).toEqual(["token", "tokenHash"]);
  });

  it("hashing is deterministic and one-way distinct", () => {
    expect(hashPushToken({ token: "AAAAAAAAAAAAAAAAAAAAAA" })).toBe(
      hashPushToken({ token: "AAAAAAAAAAAAAAAAAAAAAA" }),
    );
    expect(hashPushToken({ token: "AAAAAAAAAAAAAAAAAAAAAA" })).not.toBe(
      hashPushToken({ token: "AAAAAAAAAAAAAAAAAAAAAB" }),
    );
  });
});
