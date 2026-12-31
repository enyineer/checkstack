import { describe, expect, it } from "bun:test";
import { smtpFailure } from "./index";

describe("smtpFailure", () => {
  it("repeats a temporary refusal, never an unknown mailbox or a bad login", () => {
    expect(smtpFailure({ error: { responseCode: 451 } })).toBe("retryable");
    expect(smtpFailure({ error: { code: "ETIMEDOUT" } })).toBe("retryable");
    expect(smtpFailure({ error: { responseCode: 550 } })).toBe("permanent");
    expect(smtpFailure({ error: { code: "EAUTH", responseCode: 535 } })).toBe("permanent");
  });
});
