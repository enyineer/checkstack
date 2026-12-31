import { describe, expect, it } from "bun:test";
import type { CallFailure } from "@checkstack/voice-common";
import { attemptsAllowed } from "./call-queue";

const provider = (stage: "setup" | "reach" | "sign-in" | "call") =>
  ({ cause: "provider", stage, message: "x" }) satisfies CallFailure;

describe("attemptsAllowed", () => {
  it.each([
    ["a provider set up wrong", provider("setup"), 1],
    ["a rejected sign-in", provider("sign-in"), 1],
    ["a provider that cannot be reached", provider("reach"), 2],
    ["a refused call", provider("call"), 3],
    ["the person called", { cause: "callee", message: "x" }, 3],
    ["an unexplained failure", { cause: "unknown", message: "x" }, 3],
    ["a busy line", undefined, 3],
  ] as const)("after %s", (_name, failure, attempts) => {
    expect(attemptsAllowed({ failure })).toBe(attempts);
  });
});
