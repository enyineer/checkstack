import { describe, expect, it } from "bun:test";
import type { PersonalAccessToken } from "@checkstack/auth-common";
import {
  sortTokens,
  tokenStatusDisplay,
  validateTokenName,
} from "./apiTokens.logic";

const now = new Date("2026-12-08T12:00:00Z");
const day = 24 * 60 * 60 * 1000;

function token(
  overrides: Partial<PersonalAccessToken> & { id: string },
): PersonalAccessToken {
  return {
    name: overrides.id,
    prefix: `ckpat_${overrides.id}`,
    createdAt: new Date(now.getTime() - day),
    expiresAt: new Date(now.getTime() + 90 * day),
    lastUsedAt: null,
    revokedAt: null,
    status: "active",
    ...overrides,
  };
}

describe("tokenStatusDisplay", () => {
  it("shows active tokens as active", () => {
    expect(tokenStatusDisplay({ token: token({ id: "a" }), now })).toEqual({
      status: "up",
      label: "Active",
    });
  });

  it("flags tokens that expire within a week", () => {
    const soon = token({ id: "a", expiresAt: new Date(now.getTime() + 2 * day) });
    expect(tokenStatusDisplay({ token: soon, now }).label).toBe("Expires soon");
  });

  it("shows expired and revoked tokens", () => {
    expect(
      tokenStatusDisplay({ token: token({ id: "a", status: "expired" }), now }),
    ).toEqual({ status: "down", label: "Expired" });
    expect(
      tokenStatusDisplay({ token: token({ id: "a", status: "revoked" }), now }),
    ).toEqual({ status: "neutral", label: "Revoked" });
  });
});

describe("sortTokens", () => {
  it("puts active tokens first, newest first within a status", () => {
    const sorted = sortTokens([
      token({ id: "revoked", status: "revoked" }),
      token({ id: "old", createdAt: new Date(now.getTime() - 10 * day) }),
      token({ id: "new" }),
      token({ id: "expired", status: "expired" }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual([
      "new",
      "old",
      "expired",
      "revoked",
    ]);
  });
});

describe("validateTokenName", () => {
  it("requires a name of at most 100 characters", () => {
    expect(validateTokenName("  ")).toBeDefined();
    expect(validateTokenName("x".repeat(101))).toBeDefined();
    expect(validateTokenName("ci deploy")).toBeUndefined();
  });
});
