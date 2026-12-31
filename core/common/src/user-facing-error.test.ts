import { describe, expect, it } from "bun:test";
import {
  HTTP_REASON_PHRASES,
  isDefinitiveError,
  isUnreachableError,
  userFacingError,
} from "./user-facing-error";

const http = ({ status, message = "" }: { status: number; message?: string }) =>
  Object.assign(new Error(message), { status });

describe("userFacingError", () => {
  it("never shows a standard HTTP reason phrase, with or without a status", () => {
    for (const [status, phrases] of Object.entries(HTTP_REASON_PHRASES)) {
      for (const phrase of phrases) {
        for (const error of [
          new Error(phrase),
          new Error(phrase.toUpperCase()),
          new Error(`${phrase}.`),
          http({ status: Number(status), message: phrase }),
        ]) {
          const { message, details } = userFacingError({ error });
          expect(message.toLowerCase()).not.toContain(phrase.toLowerCase());
          expect(details).toBe(error.message);
        }
      }
    }
  });

  it("says one sentence for every server fault and keeps the raw text aside", () => {
    expect(
      userFacingError({ error: http({ status: 500, message: 'relation "x" does not exist' }) }),
    ).toEqual({
      kind: "server",
      message: "Something went wrong on the server. Try again in a moment.",
      details: 'relation "x" does not exist',
    });
    expect(
      userFacingError({ error: Object.assign(new Error("boom"), { code: "INTERNAL_SERVER_ERROR" }) }).kind,
    ).toBe("server");
  });

  it("knows a request without an answer in every browser", () => {
    for (const text of [
      "Failed to fetch",
      "Load failed",
      "NetworkError when attempting to fetch resource.",
      "The network connection was lost.",
      "fetch failed",
      "Unable to connect. Is the computer able to access the url?",
    ]) {
      const error = new TypeError(text);
      expect(userFacingError({ error })).toEqual({
        kind: "offline",
        message: "Checkstack cannot be reached.",
        details: text,
      });
      expect(isUnreachableError({ error })).toBe(true);
    }
    expect(userFacingError({ error: new DOMException("signal timed out", "TimeoutError") }).kind).toBe(
      "offline",
    );
  });

  it("tells not allowed, signed out and missing apart", () => {
    expect(userFacingError({ error: http({ status: 403, message: "Forbidden" }) })).toMatchObject({
      kind: "denied",
      message: "You do not have access to this.",
    });
    expect(userFacingError({ error: http({ status: 401, message: "Unauthorized" }) }).kind).toBe("signedOut");
    expect(
      userFacingError({ error: http({ status: 401, message: "Invalid email or password" }) }).message,
    ).toBe("Invalid email or password");
    expect(userFacingError({ error: new Error("Not found") }).kind).toBe("missing");
  });

  it("keeps a message that was written for people, without details", () => {
    expect(
      userFacingError({ error: http({ status: 400, message: "Choose a region." }) }),
    ).toEqual({ kind: "other", message: "Choose a region." });
  });

  it("hides the text of a program error and of a system code", () => {
    expect(
      userFacingError({ error: new TypeError("Cannot read properties of undefined (reading 'x')") }),
    ).toMatchObject({ kind: "other", message: "Something went wrong. Try again in a moment." });
    expect(userFacingError({ error: new Error("getaddrinfo ENOTFOUND a.example.com") })).toEqual({
      kind: "other",
      message: 'Could not resolve host "a.example.com".',
      details: "getaddrinfo ENOTFOUND a.example.com",
    });
    expect(userFacingError({ error: undefined, fallback: "Could not save." })).toEqual({
      kind: "other",
      message: "Could not save.",
    });
  });
});

describe("a failure of a system that Checkstack talks to", () => {
  const rpc = ({ code, message }: { code: string; message: string }) =>
    Object.assign(new Error(message), { code, status: 502 });

  it("keeps the sentence the server wrote about it", () => {
    const error = rpc({ code: "BAD_GATEWAY", message: "GoAlert rejected the API key (HTTP 401)." });
    expect(userFacingError({ error })).toEqual({
      kind: "other",
      message: "GoAlert rejected the API key (HTTP 401).",
    });
    expect(isUnreachableError({ error })).toBe(false);
  });

  it("words a system code in it", () => {
    const raw = "connect ECONNREFUSED 10.0.0.1:443";
    const { message, details } = userFacingError({ error: rpc({ code: "BAD_GATEWAY", message: raw }) });
    expect(message).not.toContain("ECONNREFUSED");
    expect(details).toBe(raw);
  });

  it("takes the bare phrase, or a proxy's page, as a fault of the server", () => {
    for (const error of [
      rpc({ code: "BAD_GATEWAY", message: "Bad Gateway" }),
      http({ status: 502, message: "<html>nginx</html>" }),
    ]) {
      expect(userFacingError({ error }).kind).toBe("server");
      expect(isUnreachableError({ error })).toBe(true);
    }
  });
});

describe("what to do about a failure", () => {
  it("asks again on its own only when nobody could answer", () => {
    expect([500, 502, 503, 504].map((status) => isUnreachableError({ error: http({ status }) }))).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });

  it("takes a 4xx as final, except the ones that mean later", () => {
    expect(
      [400, 401, 403, 404, 408, 409, 425, 429, 500].map((status) =>
        isDefinitiveError({ error: http({ status }) }),
      ),
    ).toEqual([true, true, true, true, false, true, false, false, false]);
  });
});
