import { describe, it, expect } from "bun:test";
import { extractErrorMessage } from "./error-utils";

describe("extractErrorMessage", () => {
  it("should extract message from Error instances", () => {
    const error = new Error("something went wrong");
    expect(extractErrorMessage(error)).toBe("something went wrong");
  });

  it("should extract message from Error subclasses", () => {
    const error = new TypeError("invalid type");
    expect(extractErrorMessage(error)).toBe("invalid type");
  });

  it("should return string errors directly", () => {
    expect(extractErrorMessage("network failure")).toBe("network failure");
  });

  it("should return the default fallback for non-Error, non-string values", () => {
    expect(extractErrorMessage(42)).toBe("An error occurred");
    expect(extractErrorMessage(undefined)).toBe("An error occurred");
    // eslint-disable-next-line unicorn/no-null
    expect(extractErrorMessage(null)).toBe("An error occurred");
    expect(extractErrorMessage({ code: 500 })).toBe("An error occurred");
  });

  // Regression: SMTP to localhost refused on ::1 and 127.0.0.1 throws an
  // AggregateError with message "", and the test-notification card showed
  // nothing at all.
  it("uses the inner errors of an AggregateError with a blank message", () => {
    const error = new AggregateError(
      [new Error("connect ECONNREFUSED ::1:1025"), new Error("connect ECONNREFUSED 127.0.0.1:1025")],
      "",
    );
    expect(extractErrorMessage(error)).toBe(
      "connect ECONNREFUSED ::1:1025; connect ECONNREFUSED 127.0.0.1:1025",
    );
  });

  it("never returns a blank message", () => {
    expect(extractErrorMessage(new Error(""))).toBe("An error occurred");
    expect(extractErrorMessage("  ", "Fallback")).toBe("Fallback");
    expect(extractErrorMessage(new Error("", { cause: new Error("root cause") }))).toBe("root cause");
    const coded = Object.assign(new Error(""), { code: "ESOCKET" });
    expect(extractErrorMessage(coded)).toBe("ESOCKET");
  });

  it("should return custom fallback when provided", () => {
    expect(extractErrorMessage(42, "Custom fallback")).toBe("Custom fallback");
  });
});
