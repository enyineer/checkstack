import { describe, expect, it } from "bun:test";
import { parseRetryAfter } from "./retry-after";

const NOW = Date.parse("2026-12-16T10:00:00Z");

describe("parseRetryAfter", () => {
  it("reads delta-seconds from a Headers object", () => {
    expect(parseRetryAfter({ headers: new Headers({ "Retry-After": "30" }), nowMs: NOW })).toBe(30_000);
  });
  it("reads a plain header record case-insensitively", () => {
    expect(parseRetryAfter({ headers: { "retry-after": "12" }, nowMs: NOW })).toBe(12_000);
  });
  it("reads an HTTP-date relative to nowMs", () => {
    const headers = new Headers({ "Retry-After": new Date(NOW + 90_000).toUTCString() });
    expect(parseRetryAfter({ headers, nowMs: NOW })).toBe(90_000);
  });
  it("reads Discord's fractional retry_after seconds from the body, preferring it over the header", () => {
    const headers = new Headers({ "Retry-After": "2" });
    expect(parseRetryAfter({ headers, body: { retry_after: 1.5, global: false }, nowMs: NOW })).toBe(1500);
  });
  it("reads Telegram's parameters.retry_after (object or JSON string)", () => {
    expect(parseRetryAfter({ body: { parameters: { retry_after: 7 } }, nowMs: NOW })).toBe(7000);
    expect(parseRetryAfter({ body: '{"parameters":{"retry_after":9}}', nowMs: NOW })).toBe(9000);
  });
  it("falls back to 60s with no hint, and honors a custom fallback", () => {
    expect(parseRetryAfter({ headers: new Headers(), nowMs: NOW })).toBe(60_000);
    expect(parseRetryAfter({ body: "not json", nowMs: NOW, fallbackMs: 5000 })).toBe(5000);
    expect(parseRetryAfter({ headers: { "Retry-After": "garbage" }, nowMs: NOW })).toBe(60_000);
  });
  it("clamps to 1 second .. 1 hour", () => {
    expect(parseRetryAfter({ headers: { "Retry-After": "0" }, nowMs: NOW })).toBe(1000);
    expect(parseRetryAfter({ body: { retry_after: 0.01 }, nowMs: NOW })).toBe(1000);
    expect(parseRetryAfter({ headers: { "Retry-After": "999999" }, nowMs: NOW })).toBe(3_600_000);
    const past = new Date(NOW - 60_000).toUTCString();
    expect(parseRetryAfter({ headers: { "Retry-After": past }, nowMs: NOW })).toBe(1000);
  });
});
