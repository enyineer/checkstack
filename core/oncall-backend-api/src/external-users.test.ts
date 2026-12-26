import { describe, expect, test } from "bun:test";
import {
  buildVerifiedEmailIndex,
  matchExternalUsers,
  type ExternalUserRef,
} from "./index";

const user = (
  id: string,
  email: string,
  verified = true,
  placeholder = false,
) => ({
  id,
  email,
  emailVerified: verified,
  emailIsPlaceholder: placeholder,
});
const ref = (
  externalId: string,
  email: string | null,
  checkstackUserId: string | null = null,
): ExternalUserRef => ({
  externalId,
  name: null,
  email,
  checkstackUserId,
});

describe("verified email index", () => {
  test("only verified, non-placeholder addresses are indexed, case-insensitively", () => {
    const index = buildVerifiedEmailIndex({
      users: [
        user("u1", "Alice@Example.com"),
        user("u2", "bob@example.com", false),
        user("u3", "carol@placeholder.invalid", true, true),
      ],
    });
    expect([...index.entries()]).toEqual([["alice@example.com", "u1"]]);
  });

  test("an address two users share matches nobody", () => {
    const index = buildVerifiedEmailIndex({
      users: [user("u1", "x@example.com"), user("u2", "X@example.com")],
    });
    expect(index.size).toBe(0);
  });
});

describe("matchExternalUsers", () => {
  const verifiedEmails = new Map([["alice@example.com", "u1"]]);

  test("matches by verified email", () => {
    const out = matchExternalUsers({
      refs: [ref("g1", " ALICE@example.com ")],
      verifiedEmails,
      manual: new Map(),
    });
    expect(out.get("g1")).toEqual({ userId: "u1", source: "email" });
  });

  test("a manual mapping wins over the email", () => {
    const out = matchExternalUsers({
      refs: [ref("g1", "alice@example.com")],
      verifiedEmails,
      manual: new Map([["g1", "u9"]]),
    });
    expect(out.get("g1")).toEqual({ userId: "u9", source: "manual" });
  });

  test("a provider that knows the user keeps it; unknown people are absent", () => {
    const out = matchExternalUsers({
      refs: [
        ref("n1", null, "u5"),
        ref("g2", "nobody@example.com"),
        ref("g3", null),
      ],
      verifiedEmails,
      manual: new Map(),
    });
    expect(out.get("n1")?.userId).toBe("u5");
    expect(out.has("g2")).toBe(false);
    expect(out.has("g3")).toBe(false);
  });
});
