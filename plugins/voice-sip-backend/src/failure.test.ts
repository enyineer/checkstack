import { describe, expect, it } from "bun:test";
import type { CallFailure } from "@checkstack/voice-common";
import { inviteStatusFailure, registerStatusFailure } from "./failure";

const verdict = (failure: CallFailure) =>
  failure.cause === "provider" ? `provider:${failure.stage}` : failure.cause;

describe("SIP call failures", () => {
  it.each([
    [401, "provider:sign-in"],
    [407, "provider:sign-in"],
    [402, "provider:call"],
    [500, "provider:call"],
    [503, "provider:call"],
    [403, "unknown"],
    [488, "unknown"],
    [404, "callee"],
    [408, "callee"],
    [410, "callee"],
    [480, "callee"],
    [484, "callee"],
    [486, "callee"],
    [487, "callee"],
    [600, "callee"],
    [603, "callee"],
    [604, "callee"],
  ])("classifies a %i answer to a call as %s", (status, expected) => {
    expect(verdict(inviteStatusFailure({ status, reason: "x" }))).toBe(expected);
  });

  it.each([
    [401, "provider:sign-in"],
    [403, "provider:sign-in"],
    [404, "provider:sign-in"],
    [423, "provider:setup"],
    [0, "provider:reach"],
    [500, "provider:reach"],
  ])("classifies a %i answer to the sign-in as %s", (status, expected) => {
    expect(verdict(registerStatusFailure({ status, message: "no" }))).toBe(
      expected,
    );
  });
});
