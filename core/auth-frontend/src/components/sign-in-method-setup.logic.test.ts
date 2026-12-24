import { describe, expect, it } from "bun:test";
import {
  lockoutMessageOf,
  noMethodEnabled,
  presentStrategyStatus,
  strategyActionLabel,
  strategyDraftDirty,
  strategyHasSettings,
  strategyKeptSecrets,
  strategyNeverSaved,
  strategySaveSummary,
  strategyStatusDescription,
  strategyUserCountLabel,
  testResetKey,
} from "./sign-in-method-setup.logic";

const withSettings = { configSchema: { properties: { url: {} } } };
const noSettings = { configSchema: { properties: {} } };

describe("strategyHasSettings / strategyNeverSaved", () => {
  it("treats a schema without properties as having no settings", () => {
    expect(strategyHasSettings({ strategy: noSettings })).toBe(false);
    expect(strategyHasSettings({ strategy: { configSchema: {} } })).toBe(false);
    expect(strategyNeverSaved({ strategy: { ...noSettings, config: undefined } })).toBe(false);
  });

  it("is never saved until a config of its settings is stored", () => {
    expect(strategyNeverSaved({ strategy: { ...withSettings, config: undefined } })).toBe(true);
    expect(strategyNeverSaved({ strategy: { ...withSettings, config: {} } })).toBe(false);
  });
});

describe("presentStrategyStatus", () => {
  it.each([
    [true, true, "on"],
    [true, false, "off"],
    [false, false, "not-set-up"],
    // Switched on without what it needs: nobody can sign in with it.
    [false, true, "not-set-up"],
  ] as const)("shows the server's verdict before the switch (%#)", (configured, enabled, expected) => {
    expect(presentStrategyStatus({ strategy: { configured, enabled } })).toBe(expected);
  });
});

describe("strategyActionLabel", () => {
  it("offers Set up only while the server says that something is missing", () => {
    expect(strategyActionLabel({ strategy: { configured: false } })).toBe("Set up");
    expect(strategyActionLabel({ strategy: { configured: true } })).toBe("Edit");
  });
});

describe("strategyUserCountLabel", () => {
  it("reads naturally for zero, one and many", () => {
    expect(strategyUserCountLabel({ userCount: 0 })).toBe("No users yet");
    expect(strategyUserCountLabel({ userCount: 1 })).toBe("1 user");
    expect(strategyUserCountLabel({ userCount: 12 })).toBe("12 users");
  });
});

describe("noMethodEnabled", () => {
  it("is true only when there are methods and none is on", () => {
    expect(noMethodEnabled({ strategies: [] })).toBe(false);
    expect(noMethodEnabled({ strategies: [{ enabled: false }, { enabled: false }] })).toBe(true);
    expect(noMethodEnabled({ strategies: [{ enabled: false }, { enabled: true }] })).toBe(false);
  });
});

describe("strategyDraftDirty", () => {
  const initial = { enabled: true, config: { url: "ldaps://a", ca: "" } };

  it("is clean for the same values, blank equal to missing", () => {
    expect(strategyDraftDirty({ initial, value: { enabled: true, config: { url: "ldaps://a" } } })).toBe(false);
  });

  it("is dirty when the switch or a value changes", () => {
    expect(strategyDraftDirty({ initial, value: { ...initial, enabled: false } })).toBe(true);
    expect(strategyDraftDirty({ initial, value: { enabled: true, config: { url: "ldaps://b" } } })).toBe(true);
    expect(strategyDraftDirty({ initial, value: { enabled: true, config: { url: "ldaps://a", ca: "x" } } })).toBe(true);
  });

  it("sees a nested change", () => {
    const nested = { enabled: true, config: { tls: { strict: true } } };
    expect(strategyDraftDirty({ initial: nested, value: { enabled: true, config: { tls: { strict: false } } } })).toBe(
      true,
    );
  });
});

describe("lockoutMessageOf", () => {
  it("returns the guard's message for a PRECONDITION_FAILED error", () => {
    expect(lockoutMessageOf({ error: { code: "PRECONDITION_FAILED", message: "No admin would keep a sign-in." } })).toBe(
      "No admin would keep a sign-in.",
    );
  });

  it("ignores every other error", () => {
    expect(lockoutMessageOf({ error: { code: "BAD_REQUEST", message: "x" } })).toBeUndefined();
    expect(lockoutMessageOf({ error: new Error("boom") })).toBeUndefined();
    expect(lockoutMessageOf({ error: undefined })).toBeUndefined();
  });
});

describe("strategyStatusDescription / strategySaveSummary / testResetKey", () => {
  it("explains what a disabled method means for its users", () => {
    expect(strategyStatusDescription({ displayName: "LDAP" })).toContain("cannot sign in");
  });

  it("says that new people are refused while registration is off", () => {
    expect(strategyStatusDescription({ displayName: "LDAP" })).not.toContain("Registration");
    expect(strategyStatusDescription({ displayName: "LDAP", newcomersRefused: true })).toContain(
      "Registration is off, so only people who already have an account can use it.",
    );
  });

  it("summarizes the save by what changes", () => {
    expect(strategySaveSummary({ displayName: "LDAP", enabled: true, wasEnabled: false })).toContain("turns it on");
    expect(strategySaveSummary({ displayName: "LDAP", enabled: false, wasEnabled: true })).toContain("can no longer sign in");
    expect(strategySaveSummary({ displayName: "LDAP", enabled: false, wasEnabled: false })).toContain("stays off");
    expect(strategySaveSummary({ displayName: "LDAP", enabled: true, wasEnabled: true })).toContain("keep signing in");
  });

  it("resets the test result when the settings change, not when only the switch does", () => {
    expect(testResetKey({ enabled: true, config: { a: 1 } })).toBe(testResetKey({ enabled: false, config: { a: 1 } }));
    expect(testResetKey({ enabled: true, config: { a: 1 } })).not.toBe(testResetKey({ enabled: true, config: { a: 2 } }));
  });
});

describe("strategyKeptSecrets", () => {
  it("keeps only the secrets the server says are stored", () => {
    expect(
      strategyKeptSecrets({
        strategy: { ...withSettings, config: { url: "u" }, storedSecretFields: ["clientSecret"] },
      }),
    ).toEqual(["clientSecret"]);
  });
  it("keeps an optional secret that was never saved as empty", () => {
    expect(
      strategyKeptSecrets({ strategy: { ...withSettings, config: { url: "u" }, storedSecretFields: [] } }),
    ).toEqual([]);
  });
  it("keeps nothing for a method that was never saved", () => {
    expect(
      strategyKeptSecrets({ strategy: { ...withSettings, config: undefined, storedSecretFields: ["x"] } }),
    ).toEqual([]);
  });
});
