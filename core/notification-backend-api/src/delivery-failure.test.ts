import { describe, expect, it } from "bun:test";
import { failureOfStatus } from "./delivery-failure";

describe("failureOfStatus", () => {
  it("repeats only what can succeed later", () => {
    for (const status of [408, 425, 429, 500, 502, 503]) {
      expect(failureOfStatus({ status })).toBe("retryable");
    }
    for (const status of [400, 401, 403, 404, 410, 413]) {
      expect(failureOfStatus({ status })).toBe("permanent");
    }
  });
});
