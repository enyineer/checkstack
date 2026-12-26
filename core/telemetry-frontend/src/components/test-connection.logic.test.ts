import { describe, expect, it } from "bun:test";
import { isVerdictCurrent, testInputKey } from "./test-connection.logic";

describe("testInputKey", () => {
  it("ignores key order", () => {
    expect(testInputKey({ sourceTypeId: "t", config: { url: "a", timeoutMs: 1 } })).toBe(
      testInputKey({ sourceTypeId: "t", config: { timeoutMs: 1, url: "a" } }),
    );
  });

  it("changes when a config value changes", () => {
    expect(testInputKey({ sourceTypeId: "t", config: { url: "http://a/metrics" } })).not.toBe(
      testInputKey({ sourceTypeId: "t", config: { url: "http://b/metrics" } }),
    );
  });
});

describe("isVerdictCurrent", () => {
  // Regression: the Prometheus scrape editor kept "Connection test passed"
  // after the URL was changed to an unreachable one.
  it("hides a verdict once the tested config was edited", () => {
    const testedKey = testInputKey({ sourceTypeId: "t", config: { url: "ok" } });
    const currentKey = testInputKey({ sourceTypeId: "t", config: { url: "changed" } });
    expect(isVerdictCurrent({ testedKey, currentKey })).toBe(false);
  });

  it("shows the verdict while the config is unchanged", () => {
    const key = testInputKey({ sourceTypeId: "t", config: { url: "ok" } });
    expect(isVerdictCurrent({ testedKey: key, currentKey: key })).toBe(true);
  });

  it("shows nothing before a test ran", () => {
    expect(isVerdictCurrent({ testedKey: undefined, currentKey: "x" })).toBe(false);
  });
});
