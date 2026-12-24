import { describe, expect, it } from "bun:test";
import {
  actionKey,
  conditionKey,
  FIELD_KEYS,
  isErrorVisible,
  triggerKey,
} from "./validation-visibility";

const untouched = { touched: new Set<string>(), submitted: false };

describe("isErrorVisible", () => {
  it("hides every error on an untouched, unsubmitted form", () => {
    expect(isErrorVisible({ state: untouched, key: FIELD_KEYS.name })).toBe(
      false,
    );
    expect(isErrorVisible({ state: untouched, key: actionKey({ id: "a" }) })).toBe(
      false,
    );
  });

  it("reveals only the touched key", () => {
    const state = { touched: new Set([FIELD_KEYS.name]), submitted: false };
    expect(isErrorVisible({ state, key: FIELD_KEYS.name })).toBe(true);
    expect(isErrorVisible({ state, key: FIELD_KEYS.runAs })).toBe(false);
  });

  it("reveals everything after a save attempt", () => {
    const state = { touched: new Set<string>(), submitted: true };
    expect(isErrorVisible({ state, key: FIELD_KEYS.runAs })).toBe(true);
    expect(isErrorVisible({ state, key: conditionKey({ index: 3 }) })).toBe(true);
  });
});

describe("card keys", () => {
  it("prefers the id and falls back to the index", () => {
    expect(triggerKey({ id: "t1", index: 0 })).toBe("trigger:t1");
    expect(triggerKey({ id: "", index: 2 })).toBe("trigger:2");
    expect(triggerKey({ index: 1 })).toBe("trigger:1");
  });
});
