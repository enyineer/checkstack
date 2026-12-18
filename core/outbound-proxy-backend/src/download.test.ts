import { describe, expect, it } from "bun:test";
import { backoffDelay, credentialHeader } from "./download";

describe("credentialHeader", () => {
  it("builds Basic from user:password and Bearer from a token", () => {
    expect(
      credentialHeader({
        rule: { credentialsScheme: "basic" },
        secretValue: "svc:pw ",
      }),
    ).toEqual({
      name: "authorization",
      value: `Basic ${Buffer.from("svc:pw").toString("base64")}`,
    });
    expect(
      credentialHeader({
        rule: { credentialsScheme: "bearer" },
        secretValue: "tok\n",
      }),
    ).toEqual({
      name: "authorization",
      value: "Bearer tok",
    });
  });
});

describe("backoffDelay", () => {
  const tuning = { baseDelayMs: 500, maxDelayMs: 8000 };

  it("doubles per attempt with jitter between 50% and 100%", () => {
    expect(backoffDelay({ attempt: 0, tuning, random: () => 1 })).toBe(500);
    expect(backoffDelay({ attempt: 0, tuning, random: () => 0 })).toBe(250);
    expect(backoffDelay({ attempt: 2, tuning, random: () => 1 })).toBe(2000);
  });

  it("is capped", () => {
    expect(backoffDelay({ attempt: 20, tuning, random: () => 1 })).toBe(8000);
  });
});
