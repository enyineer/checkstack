import { describe, expect, it } from "bun:test";
import { connectFailure, inviteFailure, setupFailure } from "./failure";

const verdict = (failure: ReturnType<typeof inviteFailure>) =>
  failure.cause === "provider" ? `provider:${failure.stage}` : failure.cause;

describe("SIP call failures", () => {
  it.each([
    ["401 Unauthorized", "provider:sign-in"],
    ["407 Proxy Authentication Required", "provider:sign-in"],
    ["Authentication rejected by the trunk (401); check username and password", "provider:sign-in"],
    ["Authentication failed after repeated challenges", "provider:sign-in"],
    ["The provider rejected the sign-in (407 Proxy Authentication Required).", "provider:sign-in"],
    ["402 Payment Required", "provider:call"],
    ["500 Server Internal Error", "provider:call"],
    ["503 Service Unavailable", "provider:call"],
    ["No response from the SIP trunk (timeout)", "provider:reach"],
    ["Cannot send INVITE: ENETUNREACH", "provider:reach"],
    ["The provider did not answer the call", "provider:reach"],
    ["403 Forbidden", "unknown"],
    ["The provider refused the call (403 Forbidden). Check the number.", "unknown"],
    ["404 Not Found", "callee"],
    ["410 Gone", "callee"],
    ["480 Temporarily Unavailable", "callee"],
    ["484 Address Incomplete", "callee"],
    ["486 Busy Here", "callee"],
    ["487 Request Terminated", "callee"],
    ["600 Busy Everywhere", "callee"],
    ["603 Decline", "callee"],
    ["604 Does Not Exist Anywhere", "callee"],
    ["488 Not Acceptable Here", "unknown"],
    ["Call canceled", "unknown"],
  ])("classifies %s after the call started as %s", (detail, expected) => {
    expect(verdict(inviteFailure(detail))).toBe(expected);
  });

  it.each([
    ["getaddrinfo ENOTFOUND sip.example.test", "provider:reach"],
    ["connect ECONNREFUSED 127.0.0.1:5060", "provider:reach"],
    ["SIP registration failed: No response from the registrar", "provider:reach"],
    ["SIP registration failed: 503 Service Unavailable", "provider:reach"],
    ["SIP registration failed: Registrar rejected the credentials", "provider:sign-in"],
    ["SIP registration failed: 403 Forbidden", "provider:sign-in"],
  ])("classifies %s before the call as %s", (detail, expected) => {
    expect(verdict(connectFailure(detail))).toBe(expected);
  });

  it("says a bare status in words", () => {
    expect(inviteFailure("503 Service Unavailable").message).toBe(
      "The phone provider refused the call (503 Service Unavailable).",
    );
    expect(verdict(setupFailure("host is required"))).toBe("provider:setup");
  });
});
