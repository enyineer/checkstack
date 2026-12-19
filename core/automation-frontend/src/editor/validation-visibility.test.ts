import { describe, expect, it } from "bun:test";
import {
  actionKey,
  conditionKey,
  describeBlockersSummary,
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

describe("describeBlockersSummary", () => {
  it("is empty without blockers", () => {
    expect(describeBlockersSummary({ count: 0, submitted: false }).label).toBe(
      "",
    );
  });

  it("words an untouched draft neutrally", () => {
    expect(describeBlockersSummary({ count: 3, submitted: false })).toEqual({
      label: "3 things to finish before saving",
      heading: "Finish these to save",
      tone: "neutral",
    });
    expect(describeBlockersSummary({ count: 1, submitted: false }).label).toBe(
      "1 thing to finish before saving",
    );
  });

  it("turns into a warning after a save attempt", () => {
    expect(describeBlockersSummary({ count: 2, submitted: true })).toEqual({
      label: "2 issues to fix",
      heading: "Fix these to save",
      tone: "warning",
    });
  });
});
