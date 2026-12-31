import { describe, expect, it } from "bun:test";
import { DEFAULT_RELEASES_URL, parseUpdatesEnv } from "./env";

describe("parseUpdatesEnv", () => {
  it("defaults to the GitHub releases endpoint and does not force off", () => {
    const env = parseUpdatesEnv({ env: {} });
    expect(env.forceOff).toBe(false);
    expect(env.releasesUrl).toBe(DEFAULT_RELEASES_URL);
    expect(env.ignored).toEqual([]);
  });

  it("forces the check off for CHECKSTACK_UPDATE_CHECK=off", () => {
    expect(parseUpdatesEnv({ env: { CHECKSTACK_UPDATE_CHECK: "off" } }).forceOff).toBe(
      true,
    );
    expect(parseUpdatesEnv({ env: { CHECKSTACK_UPDATE_CHECK: "OFF" } }).forceOff).toBe(
      true,
    );
  });

  it("ignores a value it does not understand", () => {
    const env = parseUpdatesEnv({ env: { CHECKSTACK_UPDATE_CHECK: "maybe" } });
    expect(env.forceOff).toBe(false);
    expect(env.ignored).toContain("CHECKSTACK_UPDATE_CHECK");
  });

  it("does NOT let DO_NOT_TRACK turn the check off", () => {
    const env = parseUpdatesEnv({ env: { DO_NOT_TRACK: "1" } });
    expect(env.forceOff).toBe(false);
  });

  it("accepts an http/https CHECKSTACK_UPDATE_CHECK_URL", () => {
    const env = parseUpdatesEnv({
      env: { CHECKSTACK_UPDATE_CHECK_URL: "http://127.0.0.1:8123/releases" },
    });
    expect(env.releasesUrl).toBe("http://127.0.0.1:8123/releases");
  });

  it("ignores a non-http(s) override URL", () => {
    const env = parseUpdatesEnv({
      env: { CHECKSTACK_UPDATE_CHECK_URL: "ftp://example.com/x" },
    });
    expect(env.releasesUrl).toBe(DEFAULT_RELEASES_URL);
    expect(env.ignored).toContain("CHECKSTACK_UPDATE_CHECK_URL");
  });
});
