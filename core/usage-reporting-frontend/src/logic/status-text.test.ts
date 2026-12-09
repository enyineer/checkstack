import { describe, expect, it } from "bun:test";
import { describeLevel, formatReportStatus } from "./status-text";

describe("status text", () => {
  it("names every level in sentence case", () => {
    expect(describeLevel({ level: "off" })).toBe("Off");
    expect(describeLevel({ level: "errors" })).toBe("Errors");
  });

  it("explains the last report status", () => {
    expect(formatReportStatus({ status: null })).toBe("Not sent");
    expect(formatReportStatus({ status: "ok" })).toBe("Delivered");
    expect(formatReportStatus({ status: "timeout" })).toBe("Failed: timed out");
    expect(formatReportStatus({ status: "http-503" })).toBe(
      "Failed: server answered 503",
    );
    expect(formatReportStatus({ status: "dns" })).toBe("Failed: dns");
  });
});
