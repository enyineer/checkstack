import { describe, expect, test } from "bun:test";
import {
  WELL_KNOWN_PREFIX,
  matchWellKnownHandler,
  wellKnownHandlerKey,
} from "./well-known";

const handler = (label: string) => async () => new Response(label);

describe("wellKnownHandlerKey", () => {
  test("prefixes a relative path with /.well-known", () => {
    expect(wellKnownHandlerKey({ path: "/oauth-protected-resource" })).toBe(
      "/.well-known/oauth-protected-resource",
    );
    expect(wellKnownHandlerKey({ path: "openid-configuration" })).toBe(
      "/.well-known/openid-configuration",
    );
    expect(WELL_KNOWN_PREFIX).toBe("/.well-known");
  });

  test("rejects an empty, root or traversing path", () => {
    expect(() => wellKnownHandlerKey({ path: "/" })).toThrow();
    expect(() => wellKnownHandlerKey({ path: "" })).toThrow();
    expect(() => wellKnownHandlerKey({ path: "/../api" })).toThrow();
  });
});

describe("matchWellKnownHandler", () => {
  const handlers = new Map([
    ["/api/auth", handler("api")],
    ["/.well-known/oauth-protected-resource", handler("prm")],
    ["/.well-known/oauth-authorization-server", handler("as")],
  ]);

  test("matches the exact path and RFC 8414 / RFC 9728 path-suffixed variants", async () => {
    const exact = matchWellKnownHandler({
      handlers,
      pathname: "/.well-known/oauth-protected-resource",
    });
    expect(await exact?.(new Request("http://x")).then((r) => r.text())).toBe("prm");
    const suffixed = matchWellKnownHandler({
      handlers,
      pathname: "/.well-known/oauth-protected-resource/api/ai/mcp",
    });
    expect(await suffixed?.(new Request("http://x")).then((r) => r.text())).toBe("prm");
  });

  test("does not match on a mere name prefix", () => {
    expect(
      matchWellKnownHandler({
        handlers,
        pathname: "/.well-known/oauth-protected-resource-evil",
      }),
    ).toBeUndefined();
  });

  test("never dispatches to a non-well-known handler", () => {
    expect(matchWellKnownHandler({ handlers, pathname: "/api/auth" })).toBeUndefined();
    expect(
      matchWellKnownHandler({ handlers, pathname: "/.well-known/unknown" }),
    ).toBeUndefined();
  });
});
