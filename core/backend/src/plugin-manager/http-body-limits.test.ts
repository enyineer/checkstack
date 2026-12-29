import { describe, expect, it } from "bun:test";
import { Hono } from "hono";
import {
  DEFAULT_MAX_PROCEDURE_BODY_BYTES,
  DEFAULT_MAX_REQUEST_BODY_BYTES,
} from "@checkstack/backend-api";
import {
  bodyLimitFor,
  createBodyLimitMiddleware,
  setHandlerBodyLimit,
} from "./http-body-limits";

const handler = () => async () => new Response("ok");
const upload = handler();
setHandlerBodyLimit({ handler: upload, maxBodyBytes: 4 * DEFAULT_MAX_REQUEST_BODY_BYTES });
const login = handler();
setHandlerBodyLimit({ handler: login, maxBodyBytes: 1024 });
const handlers = new Map([
  ["/api/voice/upload", upload],
  ["/api/auth", login],
  ["/api/ai/chat", handler()],
  ["/.well-known/openid-configuration", handler()],
]);
const limitFor = (pathname: string) => bodyLimitFor({ handlers, pathname });

describe("request body limits", () => {
  it("gives procedures, and everything without a handler, the small limit", () => {
    for (const path of [
      "/api/catalog/v1/createSystem",
      "/api/catalog/createSystem",
      "/rest/catalog/v1/createSystem",
      "/rest/voice/upload",
      "/.well-known/openid-configuration",
      "/",
    ]) {
      expect(limitFor(path)).toBe(DEFAULT_MAX_PROCEDURE_BODY_BYTES);
    }
  });

  it("takes the limit a handler declares, higher or lower", () => {
    expect(limitFor("/api/voice/upload/x")).toBe(4 * DEFAULT_MAX_REQUEST_BODY_BYTES);
    expect(limitFor("/api/auth/sign-in/email")).toBe(1024);
    expect(limitFor("/api/ai/chat")).toBe(DEFAULT_MAX_REQUEST_BODY_BYTES);
    expect(limitFor("/api/pluginmanager/upload-tarball")).toBe(DEFAULT_MAX_REQUEST_BODY_BYTES);
  });

  it("refuses a body over the limit before the route runs, declared or chunked", async () => {
    let served = 0;
    const app = new Hono();
    app.use("*", createBodyLimitMiddleware({ limitFor }));
    app.post("/rest/:pluginId/*", async (c) => {
      const text = await c.req.raw.text();
      served += 1;
      return c.text(String(text.length));
    });
    const send = (body: BodyInit, headers: Record<string, string> = {}) =>
      app.request("http://x/rest/catalog/v1/createSystem", {
        method: "POST",
        body,
        headers,
      });
    const chunk = new Uint8Array(1024 * 1024);
    const chunked = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 6; i++) controller.enqueue(chunk);
        controller.close();
      },
    });
    const tooLarge = String(DEFAULT_MAX_PROCEDURE_BODY_BYTES + 1);
    expect((await send("{}", { "content-length": tooLarge })).status).toBe(413);
    expect((await send(chunked)).status).toBe(413);
    expect(served).toBe(0);
    expect((await send("{}")).status).toBe(200);
  });
});
