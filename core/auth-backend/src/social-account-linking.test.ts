/**
 * The bootstrap-Connect refusal must reach the browser as a redirect, not as a
 * raw 403 JSON body. better-auth's explicit-link callback (`linkOAuthAccount`)
 * re-throws a thrown `APIError` instead of mapping its body `code`, so the
 * refusal is shaped as an `APIError("FOUND")` with its own `Location` header
 * (see `bootstrapConnectRefusedRedirect`). Pinned here; the full round trip is
 * in `oauth-callback.it.test.ts`.
 */
import { describe, expect, it } from "bun:test";
import { authRoutes, BOOTSTRAP_CONNECT_REFUSED_CODE } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { bootstrapConnectRefusedRedirect } from "./social-account-linking";

describe("bootstrapConnectRefusedRedirect", () => {
  it("is a 302 to the auth error page carrying the code, with no body", () => {
    const error = bootstrapConnectRefusedRedirect({ baseUrl: "https://cs.example" });

    expect(error.statusCode).toBe(302);
    // A body `code` would be re-mapped by the sign-in callback; the explicit
    // link callback must pass the redirect through untouched.
    expect(error.body?.code).toBeUndefined();

    const location = new Headers(error.headers).get("location") ?? "";
    expect(location).toStartWith(
      `https://cs.example${resolveRoute(authRoutes.routes.error)}`,
    );
    const params = new URL(location).searchParams;
    expect(params.get("error")).toBe(BOOTSTRAP_CONNECT_REFUSED_CODE);
    expect(params.get("error_description")).toBeTruthy();
  });
});
