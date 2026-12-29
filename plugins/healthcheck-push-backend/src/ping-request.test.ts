import { describe, expect, it } from "bun:test";
import {
  PingRequestError,
  bearerToken,
  parsePingPath,
  readPingFields,
  readPingRequestFields,
} from "./ping-request";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";

describe("parsePingPath", () => {
  it("parses a token with and without an action", () => {
    expect(parsePingPath({ pathname: `/api/push/${TOKEN}` })).toEqual({
      ok: true,
      token: TOKEN,
      action: { kind: "ok" },
    });
    expect(parsePingPath({ pathname: `/api/push/${TOKEN}/start` })).toEqual({
      ok: true,
      token: TOKEN,
      action: { kind: "start" },
    });
    expect(parsePingPath({ pathname: `/api/push/${TOKEN}/fail` })).toEqual({
      ok: true,
      token: TOKEN,
      action: { kind: "fail" },
    });
    expect(parsePingPath({ pathname: `/api/push/${TOKEN}/137` })).toEqual({
      ok: true,
      token: TOKEN,
      action: { kind: "exit", exitCode: 137 },
    });
  });

  it("parses the bearer form (no token in the path)", () => {
    expect(parsePingPath({ pathname: "/api/push" })).toEqual({
      ok: true,
      token: undefined,
      action: { kind: "ok" },
    });
    expect(parsePingPath({ pathname: "/api/push/fail" })).toEqual({
      ok: true,
      token: undefined,
      action: { kind: "fail" },
    });
    expect(parsePingPath({ pathname: "/api/push/0" })).toEqual({
      ok: true,
      token: undefined,
      action: { kind: "exit", exitCode: 0 },
    });
  });

  it("rejects every other shape", () => {
    for (const pathname of [
      "/api/pushover/x",
      `/api/push/${TOKEN}/bogus`,
      `/api/push/${TOKEN}/start/extra`,
      "/api/push/not-a-token/start",
      "/api/push/12345678901",
      `/api/push/${TOKEN}/99999`,
      "/other",
    ]) {
      expect(parsePingPath({ pathname })).toEqual({ ok: false });
    }
  });
});

describe("bearerToken", () => {
  it("reads a well-formed bearer token only", () => {
    expect(bearerToken({ headers: new Headers({ authorization: `Bearer ${TOKEN}` }) })).toBe(TOKEN);
    expect(bearerToken({ headers: new Headers({ authorization: `bearer   ${TOKEN}` }) })).toBe(TOKEN);
    expect(bearerToken({ headers: new Headers({ authorization: "Bearer short" }) })).toBeUndefined();
    expect(bearerToken({ headers: new Headers({ authorization: `Basic ${TOKEN}` }) })).toBeUndefined();
    expect(bearerToken({ headers: new Headers() })).toBeUndefined();
  });
});

describe("readPingFields", () => {
  it("maps aliases and validates", () => {
    expect(
      readPingFields({
        raw: { status: "FAILURE", msg: "boom", exit: "2", duration: "1500", data: '{"rows":3}' },
      }),
    ).toEqual({
      status: "fail",
      message: "boom",
      exitCode: 2,
      durationMs: 1500,
      payload: '{"rows":3}',
    });
  });

  it("accepts a structured payload and stores it as JSON text", () => {
    expect(readPingFields({ raw: { payload: { rows: 3 } } }).payload).toBe('{"rows":3}');
  });

  it("rejects bad values with a readable error", () => {
    expect(() => readPingFields({ raw: { status: "maybe" } })).toThrow(PingRequestError);
    expect(() => readPingFields({ raw: { exitCode: "x" } })).toThrow("exitCode must be an integer");
    expect(() => readPingFields({ raw: { duration: "-1" } })).toThrow("whole number of milliseconds");
    expect(() => readPingFields({ raw: { payload: "{nope" } })).toThrow("payload must be valid JSON");
    expect(() => readPingFields({ raw: { payload: { big: "x".repeat(20_000) } } })).toThrow("at most");
  });

  it("clips a long message", () => {
    expect(readPingFields({ raw: { message: "x".repeat(5000) } }).message).toHaveLength(2000);
  });
});

describe("text the database refuses", () => {
  it("is removed from the message, also where the cut splits an emoji", async () => {
    expect(readPingFields({ raw: { message: "a\u0000b" } }).message).not.toContain("\u0000");
    const { message } = readPingFields({ raw: { message: "x".repeat(499) + "\u{1F600}" } });
    expect(message!.isWellFormed()).toBe(true);
    const long = readPingFields({ raw: { message: "\u{1F600}".repeat(2000) + "x" } }).message!;
    expect(long.isWellFormed()).toBe(true);
    const shifted = readPingFields({ raw: { message: "x" + "\u{1F600}".repeat(2000) } }).message!;
    expect(shifted.isWellFormed()).toBe(true);
  });

  it("is removed from the values of the payload, which is otherwise kept as sent", () => {
    const bad = '{"text":"a\\u0000b","half":"\\ud83d","rows":3}';
    const { payload } = readPingFields({ raw: { payload: bad } });
    const parsed = JSON.parse(payload!);
    expect(parsed.rows).toBe(3);
    expect(parsed.text).not.toContain("\u0000");
    expect(parsed.half.isWellFormed()).toBe(true);
    const good = '{ "rows": 3,  "name": "caf\\u00e9" }';
    expect(readPingFields({ raw: { payload: good } }).payload).toBe(good);
  });
});

describe("readPingRequestFields", () => {
  const post = ({ body, type }: { body: string; type?: string }) =>
    new Request(`http://x/api/push/${TOKEN}?msg=from-query`, {
      method: "POST",
      body,
      ...(type ? { headers: { "content-type": type } } : {}),
    });

  it("reads the query string for a GET", async () => {
    const result = await readPingRequestFields({
      request: new Request(`http://x/api/push/${TOKEN}?status=fail&msg=down&exit=3`),
    });
    expect(result).toEqual({
      tooLarge: false,
      fields: { status: "fail", message: "down", exitCode: 3 },
    });
  });

  it("reads a JSON body, which wins over the query", async () => {
    const result = await readPingRequestFields({
      request: post({ body: '{"message":"from-body","durationMs":42}', type: "application/json" }),
    });
    expect(result).toEqual({
      tooLarge: false,
      fields: { message: "from-body", durationMs: 42 },
    });
  });

  it("reads a form body", async () => {
    const result = await readPingRequestFields({
      request: post({ body: "message=hello&exitCode=0", type: "application/x-www-form-urlencoded" }),
    });
    expect(result).toEqual({ tooLarge: false, fields: { message: "hello", exitCode: 0 } });
  });

  it("treats plain text (and unlabeled curl --data) as the message", async () => {
    const plain = await readPingRequestFields({ request: post({ body: "backup failed", type: "text/plain" }) });
    expect(plain).toEqual({ tooLarge: false, fields: { message: "backup failed" } });
    const curlData = await readPingRequestFields({
      request: post({ body: "backup failed", type: "application/x-www-form-urlencoded" }),
    });
    expect(curlData).toEqual({ tooLarge: false, fields: { message: "backup failed" } });
  });

  it("refuses an oversized body, declared or streamed", async () => {
    const big = "x".repeat(70 * 1024);
    expect(await readPingRequestFields({ request: post({ body: big, type: "text/plain" }) })).toEqual({
      tooLarge: true,
    });
    const chunked = new Request("http://x/api/push", {
      method: "POST",
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(40 * 1024));
          controller.enqueue(new Uint8Array(40 * 1024));
          controller.close();
        },
      }),
      // @ts-expect-error Bun/undici require duplex for a streamed body
      duplex: "half",
    });
    expect(await readPingRequestFields({ request: chunked })).toEqual({ tooLarge: true });
  });

  it("rejects malformed JSON", async () => {
    await expect(
      readPingRequestFields({ request: post({ body: "{nope", type: "application/json" }) }),
    ).rejects.toThrow("not valid JSON");
    await expect(
      readPingRequestFields({ request: post({ body: "[1]", type: "application/json" }) }),
    ).rejects.toThrow("must be an object");
  });
});
