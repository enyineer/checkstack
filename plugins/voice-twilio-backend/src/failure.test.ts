import { describe, expect, it } from "bun:test";
import { requestFailure, statusFailure } from "./failure";
import { TwilioApiError } from "./rest";

const verdict = (failure: ReturnType<typeof requestFailure>) =>
  failure.cause === "provider" ? `provider:${failure.stage}` : failure.cause;

describe("Twilio call failures", () => {
  it.each([
    [401, 20_003, "provider:sign-in"],
    [404, 20_404, "provider:sign-in"],
    [403, 10_001, "provider:sign-in"],
    [400, 21_212, "provider:call"],
    [400, 21_606, "provider:call"],
    [500, undefined, "provider:reach"],
    [503, undefined, "provider:reach"],
    [400, 21_211, "callee"],
    [400, 21_214, "callee"],
    [400, 13_224, "callee"],
    [400, 21_215, "unknown"],
    [400, 21_219, "unknown"],
    [429, 20_429, "unknown"],
    [400, undefined, "unknown"],
  ] as const)("classifies HTTP %i code %s as %s", (status, code, expected) => {
    const error = new TwilioApiError("Twilio said no", status, code);
    expect(verdict(requestFailure({ error }))).toBe(expected);
  });

  it("counts an unreachable API as the provider", () => {
    expect(verdict(requestFailure({ error: new Error("fetch failed") }))).toBe(
      "provider:reach",
    );
  });

  it.each([
    ["failed", "404", "callee"],
    ["failed", "486", "callee"],
    ["failed", "603", "callee"],
    ["failed", "503", "provider:call"],
    ["failed", "403", "unknown"],
    ["failed", undefined, "unknown"],
    ["canceled", undefined, "unknown"],
  ] as const)("classifies a %s call with SIP %s as %s", (status, sip, expected) => {
    expect(
      verdict(
        statusFailure({ status, sipResponseCode: sip, errorMessage: undefined }),
      ),
    ).toBe(expected);
  });
});
