import { describe, expect, it } from "bun:test";
import { Hono } from "hono";
import { withResponseHeaders } from "./api-router";

describe("withResponseHeaders", () => {
  it("returns the response untouched when nothing was added", () => {
    const response = new Response("x", { status: 200 });
    expect(withResponseHeaders({ response, extra: new Headers() })).toBe(response);
    expect(withResponseHeaders({ response, extra: undefined })).toBe(response);
  });

  it("appends every Set-Cookie separately and keeps the body and status", async () => {
    const extra = new Headers();
    extra.append("set-cookie", "a=1; Path=/; Expires=Wed, 21 Oct 2026 07:28:00 GMT");
    extra.append("set-cookie", "b=2; Path=/api/auth; HttpOnly");
    extra.set("x-correlation-id", "abc");
    const response = new Response("body", {
      status: 201,
      headers: { "content-type": "application/json", "set-cookie": "c=3" },
    });
    const merged = withResponseHeaders({ response, extra });
    expect(merged.status).toBe(201);
    expect(await merged.text()).toBe("body");
    expect(merged.headers.get("content-type")).toBe("application/json");
    expect(merged.headers.get("x-correlation-id")).toBe("abc");
    expect(merged.headers.getSetCookie()).toEqual([
      "c=3",
      "a=1; Path=/; Expires=Wed, 21 Oct 2026 07:28:00 GMT",
      "b=2; Path=/api/auth; HttpOnly",
    ]);
  });

  it("survives Hono's newResponse with each cookie intact", async () => {
    const app = new Hono();
    app.get("/", (c) => {
      const extra = new Headers();
      extra.append("set-cookie", "a=1");
      extra.append("set-cookie", "b=2");
      const merged = withResponseHeaders({
        response: new Response("ok"),
        extra,
      });
      return c.newResponse(merged.body, merged);
    });
    const res = await app.request("/");
    expect(res.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });
});
