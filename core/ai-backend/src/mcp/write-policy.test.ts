import { describe, expect, test } from "bun:test";
import { isEffectPermittedByPolicy } from "./write-policy";

describe("isEffectPermittedByPolicy", () => {
  test.each([
    ["none", "read", true],
    ["none", "mutate", false],
    ["none", "destructive", false],
    ["non-destructive", "read", true],
    ["non-destructive", "mutate", true],
    ["non-destructive", "destructive", false],
    ["all", "read", true],
    ["all", "mutate", true],
    ["all", "destructive", true],
  ] as const)("%s + %s -> %s", (policy, effect, expected) => {
    expect(isEffectPermittedByPolicy({ policy, effect })).toBe(expected);
  });
});
