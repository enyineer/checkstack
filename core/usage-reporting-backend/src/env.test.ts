import { describe, expect, it } from "bun:test";
import { DEFAULT_USAGE_REPORT_ENDPOINT } from "@checkstack/usage-reporting-common";
import { parseUsageReportingEnv } from "./env";

const parse = (env: Record<string, string | undefined>) =>
  parseUsageReportingEnv({ env });

describe("parseUsageReportingEnv", () => {
  it("has no override and the default endpoint when nothing is set", () => {
    expect(parse({})).toEqual({
      override: undefined,
      endpoint: DEFAULT_USAGE_REPORT_ENDPOINT,
      ignored: [],
    });
  });

  for (const level of ["off", "basic", "usage", "errors"] as const) {
    it(`reads CHECKSTACK_USAGE_REPORTING=${level}`, () => {
      expect(parse({ CHECKSTACK_USAGE_REPORTING: level }).override).toBe(level);
    });
  }

  it("is case-insensitive and trims", () => {
    expect(parse({ CHECKSTACK_USAGE_REPORTING: "  USAGE " }).override).toBe("usage");
  });

  it("ignores and reports an invalid level", () => {
    const result = parse({ CHECKSTACK_USAGE_REPORTING: "everything" });
    expect(result.override).toBeUndefined();
    expect(result.ignored).toEqual(["CHECKSTACK_USAGE_REPORTING"]);
  });

  it("maps DO_NOT_TRACK=1 to off", () => {
    expect(parse({ DO_NOT_TRACK: "1" }).override).toBe("off");
    expect(parse({ DO_NOT_TRACK: "true" }).override).toBe("off");
  });

  it("lets DO_NOT_TRACK win over an explicit level", () => {
    expect(
      parse({ DO_NOT_TRACK: "1", CHECKSTACK_USAGE_REPORTING: "errors" }).override,
    ).toBe("off");
  });

  it("does not treat DO_NOT_TRACK=0 as a signal", () => {
    expect(parse({ DO_NOT_TRACK: "0" }).override).toBeUndefined();
  });

  it("accepts an http(s) endpoint override", () => {
    expect(
      parse({ CHECKSTACK_USAGE_REPORTING_ENDPOINT: "http://localhost:8787/v1/report" })
        .endpoint,
    ).toBe("http://localhost:8787/v1/report");
  });

  it("rejects a non-http endpoint and keeps the default", () => {
    const result = parse({ CHECKSTACK_USAGE_REPORTING_ENDPOINT: "file:///etc/passwd" });
    expect(result.endpoint).toBe(DEFAULT_USAGE_REPORT_ENDPOINT);
    expect(result.ignored).toEqual(["CHECKSTACK_USAGE_REPORTING_ENDPOINT"]);
    expect(
      parse({ CHECKSTACK_USAGE_REPORTING_ENDPOINT: "not a url" }).endpoint,
    ).toBe(DEFAULT_USAGE_REPORT_ENDPOINT);
  });
});
