import { describe, expect, it } from "bun:test";
import { Hono } from "hono";
import { createPublicPathRegistry } from "./public-host/public-path-registry";
import { createSecurityHeadersMiddleware } from "./security-headers";

function app() {
  const registry = createPublicPathRegistry();
  const points = registry.extensionPoint({ plugin: { pluginId: "triage", title: "Triage" } });
  points.allowFraming({ pathPrefix: "/triage/wall" });
  const hono = new Hono();
  hono.use(
    "*",
    createSecurityHeadersMiddleware({
      isFrameable: async (c) =>
        c.req.header("host") === "status.example.com" ||
        registry.isFrameable(c.req.path),
    }),
  );
  hono.get("/api/x", (c) => {
    c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    return c.json({});
  });
  hono.get("/assets/app.js", () => new Response("x"));
  hono.get("*", (c) => c.html("<!doctype html>"));
  return hono;
}

describe("security headers outside the API", () => {
  it.each(["/", "/index.html", "/auth/oauth-consent", "/triage/wall-links", "/assets/app.js"])(
    "refuses framing of %s",
    async (path) => {
      const res = await app().request(path);
      expect(res.headers.get("X-Frame-Options")).toBe("DENY");
      expect(res.headers.get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    },
  );

  it("lets a surface made for embedding be framed", async () => {
    for (const res of [
      await app().request("/triage/wall"),
      await app().request("/", { headers: { host: "status.example.com" } }),
    ]) {
      expect(res.headers.has("X-Frame-Options")).toBe(false);
      expect(res.headers.has("Content-Security-Policy")).toBe(false);
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    }
  });

  it("keeps the stricter policy of an API response", async () => {
    const res = await app().request("/api/x");
    expect(res.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
  });
});
