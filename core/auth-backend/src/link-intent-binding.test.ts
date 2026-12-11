/**
 * Guard: a "Connect" (link intent) completes only in the browser that started
 * it, for EVERY sign-in strategy.
 *
 * A link intent token travels in URLs (`/saml/login?linkIntent=`), the SAML
 * RelayState and request bodies, so the token alone must never link an
 * identity: whoever read or forwarded it could otherwise link their own
 * identity to the minting user, or make a victim's browser deliver the
 * victim's assertion onto the attacker's account (finding H1). The core
 * enforces this structurally:
 *
 * - `upsertExternalUser` takes a `BoundLinkIntent` (token AND binding), so a
 *   strategy cannot even compile a token-only Connect;
 * - the binding comes only from `bindLinkIntent`, which requires the live
 *   session that minted the intent (`mayBindLinkIntent`);
 * - consumption requires the matching binding (`isLinkIntentUsable`).
 *
 * This file pins the pure decisions per case, and scans every backend plugin
 * that registers a strategy with `supportsLinkIntent: true` to prove it binds
 * the intent from the browser request's cookies before linking. OAuth
 * strategies (better-auth `linkSocial`) are bound by better-auth's signed,
 * cookie-bound OAuth state instead and never see a link intent.
 */
import { describe, expect, it } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  authContract,
  BoundLinkIntentSchema,
  type BoundLinkIntent,
} from "@checkstack/auth-common";
import {
  hashLinkIntentToken,
  isLinkIntentUsable,
  mayBindLinkIntent,
  type LinkIntentRowFacts,
} from "./account-linking-store";

const now = new Date("2026-12-01T12:00:00Z");
const later = new Date(now.getTime() + 60_000);
const earlier = new Date(now.getTime() - 1);

const row = (overrides: Partial<LinkIntentRowFacts> = {}): LinkIntentRowFacts => ({
  providerId: "saml",
  expiresAt: later,
  sessionId: "minting-session",
  bindingHash: null,
  ...overrides,
});

describe("mayBindLinkIntent", () => {
  it("binds for the minting session, right provider, before expiry", () => {
    expect(
      mayBindLinkIntent({
        row: row(),
        providerId: "saml",
        requestSessionId: "minting-session",
        now,
      }),
    ).toBe(true);
  });

  it("refuses another browser's session (a forwarded link)", () => {
    expect(
      mayBindLinkIntent({
        row: row(),
        providerId: "saml",
        requestSessionId: "victim-session",
        now,
      }),
    ).toBe(false);
  });

  it("refuses a request without a session", () => {
    expect(
      mayBindLinkIntent({ row: row(), providerId: "saml", requestSessionId: undefined, now }),
    ).toBe(false);
  });

  it("refuses an intent minted without a session", () => {
    expect(
      mayBindLinkIntent({
        row: row({ sessionId: null }),
        providerId: "saml",
        requestSessionId: "minting-session",
        now,
      }),
    ).toBe(false);
  });

  it("refuses a second bind, another provider, an expired or unknown intent", () => {
    const base = { providerId: "saml", requestSessionId: "minting-session", now };
    expect(mayBindLinkIntent({ ...base, row: row({ bindingHash: "aa" }) })).toBe(false);
    expect(mayBindLinkIntent({ ...base, row: row({ providerId: "ldap" }) })).toBe(false);
    expect(mayBindLinkIntent({ ...base, row: row({ expiresAt: earlier }) })).toBe(false);
    expect(mayBindLinkIntent({ ...base, row: undefined })).toBe(false);
  });
});

describe("isLinkIntentUsable", () => {
  it("accepts the matching binding", async () => {
    const binding = await hashLinkIntentToken("the-binding");
    expect(
      isLinkIntentUsable({
        row: row({ bindingHash: binding }),
        providerId: "saml",
        presentedBindingHash: binding,
        now,
      }),
    ).toBe(true);
  });

  it("H1 regression: a valid intent without its binding is refused", async () => {
    const binding = await hashLinkIntentToken("the-binding");
    expect(
      isLinkIntentUsable({
        row: row({ bindingHash: binding }),
        providerId: "saml",
        presentedBindingHash: undefined,
        now,
      }),
    ).toBe(false);
  });

  it("refuses a wrong binding and a never-bound intent", async () => {
    const binding = await hashLinkIntentToken("the-binding");
    const wrong = await hashLinkIntentToken("guess");
    expect(
      isLinkIntentUsable({
        row: row({ bindingHash: binding }),
        providerId: "saml",
        presentedBindingHash: wrong,
        now,
      }),
    ).toBe(false);
    expect(
      isLinkIntentUsable({
        row: row({ bindingHash: null }),
        providerId: "saml",
        presentedBindingHash: wrong,
        now,
      }),
    ).toBe(false);
  });

  it("refuses an expired intent or another provider even with the binding", async () => {
    const binding = await hashLinkIntentToken("the-binding");
    const bound = { bindingHash: binding };
    expect(
      isLinkIntentUsable({
        row: row({ ...bound, expiresAt: earlier }),
        providerId: "saml",
        presentedBindingHash: binding,
        now,
      }),
    ).toBe(false);
    expect(
      isLinkIntentUsable({
        row: row(bound),
        providerId: "ldap",
        presentedBindingHash: binding,
        now,
      }),
    ).toBe(false);
  });
});

describe("the contract requires a bound intent", () => {
  it("upsertExternalUser refuses a token-only link intent", () => {
    expect(BoundLinkIntentSchema.safeParse({ token: "t".repeat(32) }).success).toBe(false);
    expect(
      BoundLinkIntentSchema.safeParse({ token: "t".repeat(32), binding: "b".repeat(32) })
        .success,
    ).toBe(true);
  });

  it("upsertExternalUser's input schema rejects a token string", () => {
    const schema = authContract.upsertExternalUser["~orpc"].inputSchema;
    const base = {
      email: "a@example.com",
      name: "A",
      providerId: "saml",
      accountId: "a",
      password: "x",
    };
    expect(schema?.["~standard"].validate({ ...base, linkIntent: "t".repeat(32) }))
      .toMatchObject({ issues: expect.any(Array) });
  });

  it("a token string does not type-check as a link intent", () => {
    // @ts-expect-error a bare token is not a BoundLinkIntent
    const tokenOnly: BoundLinkIntent = "token";
    expect(BoundLinkIntentSchema.safeParse(tokenOnly).success).toBe(false);
  });
});

/** Every non-test source file under `dir`. */
function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.includes(".test.") &&
        !f.endsWith(".d.ts") &&
        // Generated artifacts (e.g. the AI docs index) quote code samples.
        !f.includes("generated"),
    )
    .map((f) => join(dir, f));
}

describe("every link-intent strategy binds the intent to the browser", () => {
  const repoRoot = resolve(import.meta.dir, "..", "..", "..");
  const backendPackages = ["core", "plugins"].flatMap((top) =>
    readdirSync(join(repoRoot, top))
      .filter((name) => name.endsWith("-backend"))
      .map((name) => join(repoRoot, top, name, "src")),
  );
  const strategies = backendPackages
    .map((src) => ({
      src,
      sources: sourceFiles(src).map((file) => readFileSync(file, "utf8")),
    }))
    .filter(({ sources }) =>
      sources.some((text) => /supportsLinkIntent:\s*true/.test(text)),
    );

  it("finds the known Connect strategies (the guard is not vacuous)", () => {
    const names = strategies.map(({ src }) => src.split("/").at(-2));
    expect(names).toContain("auth-saml-backend");
    expect(names).toContain("auth-ldap-backend");
  });

  for (const { src, sources } of strategies) {
    const name = src.split("/").at(-2);
    const text = sources.join("\n");

    it(`${name} binds every link intent from the browser request's cookies`, () => {
      expect(text).toMatch(/authClient\.bindLinkIntent\(/);
      expect(text).toMatch(/cookieHeader:\s*req\.headers\.get\("cookie"\)/);
    });

    it(`${name} hands upsertExternalUser only a bound link intent`, () => {
      // The compiler enforces the shape (BoundLinkIntentSchema); this pins
      // that the strategy carries the bound value, not a raw token.
      expect(text).toMatch(/linkIntent:\s*BoundLinkIntent \| undefined/);
      expect(text).toMatch(/LINK_INTENT_BROWSER_MISMATCH_MESSAGE/);
    });
  }
});
