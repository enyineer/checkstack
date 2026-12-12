import { describe, expect, it } from "bun:test";
import {
  needsDecision,
  parseReleaseMajor,
  resolveEffectiveLevel,
  type ConsentState,
} from "./consent";

const undecided: ConsentState = {
  level: undefined,
  acknowledgedSchemaVersion: undefined,
  declinedAtMajor: undefined,
};

describe("parseReleaseMajor", () => {
  it("reads the major", () => {
    expect(parseReleaseMajor({ version: "1.4.2" })).toBe(1);
    expect(parseReleaseMajor({ version: "v0.149.0" })).toBe(0);
    expect(parseReleaseMajor({ version: "unknown" })).toBeUndefined();
  });
});

describe("needsDecision matrix", () => {
  it("asks when there is no decision", () => {
    expect(needsDecision({ state: undecided, envOverride: undefined, releaseMajor: 1 })).toBe(true);
  });

  it("never asks when the environment pre-answered, whatever the state", () => {
    for (const state of [
      undecided,
      { level: "basic", acknowledgedSchemaVersion: 0, declinedAtMajor: undefined },
      { level: "off", acknowledgedSchemaVersion: 1, declinedAtMajor: 0 },
    ] satisfies ConsentState[]) {
      expect(needsDecision({ state, envOverride: "off", releaseMajor: 9 })).toBe(false);
      expect(needsDecision({ state, envOverride: "errors", releaseMajor: 9 })).toBe(false);
    }
  });

  it("does not ask again while a non-off decision is current", () => {
    const state: ConsentState = {
      level: "usage",
      acknowledgedSchemaVersion: 1,
      declinedAtMajor: undefined,
    };
    expect(needsDecision({ state, envOverride: undefined, schemaVersion: 1, releaseMajor: 5 })).toBe(false);
  });

  it("asks again when a category was added after a non-off decision", () => {
    const state: ConsentState = {
      level: "basic",
      acknowledgedSchemaVersion: 1,
      declinedAtMajor: undefined,
    };
    expect(needsDecision({ state, envOverride: undefined, schemaVersion: 2, releaseMajor: 1 })).toBe(true);
  });

  it("treats a missing acknowledged version as outdated", () => {
    const state: ConsentState = {
      level: "basic",
      acknowledgedSchemaVersion: undefined,
      declinedAtMajor: undefined,
    };
    expect(needsDecision({ state, envOverride: undefined, schemaVersion: 1, releaseMajor: 1 })).toBe(true);
  });

  it("does not nag an off decision within the same major", () => {
    const state: ConsentState = {
      level: "off",
      acknowledgedSchemaVersion: 1,
      declinedAtMajor: 1,
    };
    expect(needsDecision({ state, envOverride: undefined, releaseMajor: 1 })).toBe(false);
  });

  it("asks an off decision once the release major increases", () => {
    const state: ConsentState = {
      level: "off",
      acknowledgedSchemaVersion: 1,
      declinedAtMajor: 1,
    };
    expect(needsDecision({ state, envOverride: undefined, releaseMajor: 2 })).toBe(true);
  });

  it("does not ask an off decision when the release major is unknown", () => {
    const state: ConsentState = {
      level: "off",
      acknowledgedSchemaVersion: 1,
      declinedAtMajor: 1,
    };
    expect(needsDecision({ state, envOverride: undefined, releaseMajor: undefined })).toBe(false);
  });

  it("a schema bump alone does not re-ask an off decision", () => {
    const state: ConsentState = {
      level: "off",
      acknowledgedSchemaVersion: 1,
      declinedAtMajor: 1,
    };
    expect(needsDecision({ state, envOverride: undefined, schemaVersion: 2, releaseMajor: 1 })).toBe(false);
  });
});

describe("resolveEffectiveLevel", () => {
  it("is off and admin-owned before a decision", () => {
    expect(resolveEffectiveLevel({ state: { level: undefined }, envOverride: undefined })).toEqual({
      level: "off",
      source: "admin",
    });
  });
  it("uses the stored decision", () => {
    expect(resolveEffectiveLevel({ state: { level: "usage" }, envOverride: undefined })).toEqual({
      level: "usage",
      source: "admin",
    });
  });
  it("lets the environment win", () => {
    expect(resolveEffectiveLevel({ state: { level: "errors" }, envOverride: "off" })).toEqual({
      level: "off",
      source: "environment",
    });
  });
});
