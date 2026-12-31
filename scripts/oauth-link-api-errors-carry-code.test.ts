/**
 * Guard: every `APIError` the better-auth account-linking hook throws carries a
 * body `code`.
 *
 * better-auth's OAuth callback catches an `APIError` from the account insert
 * only when it has a body `code` (`callback.mjs`:
 * `if (isAPIError(e) && e.body?.code) redirectOnError(e.body.code, ...)`).
 * Without one it re-throws, and better-auth answers the browser with a raw
 * 403 JSON body: the user sees the refusal as an unreadable JSON blob instead
 * of the auth error page. A GitHub "Connect" started from an account still on
 * its administrator-set password hit exactly that (`bootstrap_connect_refused`).
 *
 * The one deliberate exception is the waiting-page redirect: a
 * `APIError("FOUND")` with no body, whose own `Location` + `Set-Cookie`
 * headers must reach the browser untouched. Every other refusal in the hook
 * must carry a `code` so the callback maps it to `/auth/error?error=<code>`.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const LINKING_HOOK = path.join(
  ROOT,
  "core/auth-backend/src/social-account-linking.ts",
);

/**
 * The text of every `new APIError(...)` call in `source`, by matching the
 * parentheses so an object body with nested calls still comes out whole.
 */
function apiErrorCalls(source: string): string[] {
  const marker = "new APIError(";
  const calls: string[] = [];
  let index = source.indexOf(marker);
  while (index !== -1) {
    const start = index + marker.length;
    let depth = 1;
    let cursor = start;
    for (; cursor < source.length && depth > 0; cursor++) {
      const char = source[cursor];
      if (char === "(") depth++;
      else if (char === ")") depth--;
    }
    calls.push(source.slice(start, cursor - 1));
    index = source.indexOf(marker, cursor);
  }
  return calls;
}

/** A body `code` the callback can map to an error redirect. */
const carriesCode = (call: string): boolean => /\bcode\s*:/.test(call);

/** The waiting-page redirect: `new APIError("FOUND", undefined, headers)`. */
const isHeaderRedirect = (call: string): boolean =>
  /^\s*"FOUND"\s*,\s*undefined\b/.test(call);

describe("OAuth account-linking APIErrors carry a body code", () => {
  it("every thrown APIError is either coded or the FOUND redirect", () => {
    const source = readFileSync(LINKING_HOOK, "utf8");
    const calls = apiErrorCalls(source);
    // The hook throws (bootstrap refusal, user-not-found, pending, redirect):
    // an empty list would mean the scan broke, not that the rule holds.
    expect(calls.length).toBeGreaterThan(0);
    const offenders = calls.filter(
      (call) => !carriesCode(call) && !isHeaderRedirect(call),
    );
    expect(offenders).toEqual([]);
  });

  it("the bootstrap Connect refusal is the redirect helper, not a plain FORBIDDEN", () => {
    const source = readFileSync(LINKING_HOOK, "utf8");
    // A plain `APIError("FORBIDDEN", ...)` from the explicit-link callback is
    // answered raw (403 JSON), so the refusal must be the redirect helper.
    expect(source).toContain("throw bootstrapConnectRefusedRedirect({ baseUrl })");
  });
});
