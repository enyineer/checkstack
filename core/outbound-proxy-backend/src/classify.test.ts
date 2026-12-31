import { describe, expect, it } from "bun:test";
import { classifyStatus, classifyTransportError } from "./classify";

const err = (code: string, message = code) =>
  Object.assign(new Error(message), { code });

describe("classifyTransportError", () => {
  it("maps untrusted-certificate codes to tls-untrusted (not retried)", () => {
    for (const code of [
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "SELF_SIGNED_CERT_IN_CHAIN",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    ]) {
      expect(
        classifyTransportError({ error: err(code), viaProxy: false }),
      ).toMatchObject({
        kind: "tls-untrusted",
        retriable: false,
      });
    }
  });

  it("separates expired / name-mismatch certificates (tls-other) from untrusted ones", () => {
    expect(
      classifyTransportError({
        error: err("CERT_HAS_EXPIRED"),
        viaProxy: false,
      }).kind,
    ).toBe("tls-other");
    expect(
      classifyTransportError({
        error: err("ERR_TLS_CERT_ALTNAME_INVALID"),
        viaProxy: false,
      }).kind,
    ).toBe("tls-other");
  });

  it("classifies DNS, connect and timeout failures as retriable transport errors", () => {
    expect(
      classifyTransportError({ error: err("ENOTFOUND"), viaProxy: false }),
    ).toMatchObject({
      kind: "dns",
    });
    expect(
      classifyTransportError({ error: err("ECONNREFUSED"), viaProxy: false }),
    ).toMatchObject({
      kind: "connect",
      retriable: true,
    });
    expect(
      classifyTransportError({
        error: Object.assign(new Error("t"), { name: "TimeoutError" }),
        viaProxy: false,
      }),
    ).toMatchObject({ kind: "timeout", retriable: true });
  });

  it("blames the proxy when a proxy sits in the path", () => {
    expect(
      classifyTransportError({ error: err("ECONNREFUSED"), viaProxy: true })
        .kind,
    ).toBe("proxy");
    expect(
      classifyTransportError({ error: err("ENOTFOUND"), viaProxy: true }).kind,
    ).toBe("proxy");
  });

  it("reads the proxy tunnel status: 407 is proxy-auth, 502 retriable proxy, others proxy", () => {
    const tunnel = (status: string) =>
      err(
        "ERR_PROXY_TUNNEL",
        `Proxy refused to open a tunnel: ${status} Reason`,
      );
    expect(
      classifyTransportError({ error: tunnel("407"), viaProxy: true }),
    ).toMatchObject({
      kind: "proxy-auth",
      retriable: false,
    });
    expect(
      classifyTransportError({ error: tunnel("502"), viaProxy: true }),
    ).toMatchObject({
      kind: "proxy",
      retriable: true,
    });
    expect(
      classifyTransportError({ error: tunnel("403"), viaProxy: true }),
    ).toMatchObject({
      kind: "proxy",
      retriable: false,
    });
  });

  it("recognizes an abort", () => {
    expect(
      classifyTransportError({
        error: Object.assign(new Error("x"), { name: "AbortError" }),
        viaProxy: false,
      }).kind,
    ).toBe("aborted");
  });
});

describe("classifyStatus", () => {
  it("types the statuses admins act on", () => {
    expect(classifyStatus({ status: 401 }).kind).toBe("unauthorized");
    expect(classifyStatus({ status: 403 }).kind).toBe("forbidden");
    expect(classifyStatus({ status: 404 }).kind).toBe("not-found");
    expect(classifyStatus({ status: 407 }).kind).toBe("proxy-auth");
  });

  it("retries 429 and 5xx only", () => {
    expect(classifyStatus({ status: 429 }).retriable).toBe(true);
    expect(classifyStatus({ status: 503 }).retriable).toBe(true);
    expect(classifyStatus({ status: 400 }).retriable).toBe(false);
    expect(classifyStatus({ status: 404 }).retriable).toBe(false);
  });
});
