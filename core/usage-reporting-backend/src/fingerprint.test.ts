import { describe, expect, it } from "bun:test";
import { createFirstPartyMatcher } from "./first-party";
import {
  fingerprintError,
  hashLocation,
  sanitizeFingerprint,
  topRepoFrame,
} from "./fingerprint";

const stack = [
  "TypeError: Cannot read properties of undefined (reading 'secret-customer')",
  "    at node:internal/foo (node:internal/foo:1:1)",
  "    at computeThing (/Users/alice/work/checkstack/core/catalog-backend/src/service.ts:42:13)",
  "    at async handler (/Users/alice/work/checkstack/core/backend/src/x.ts:9:3)",
].join("\n");

describe("topRepoFrame", () => {
  it("returns the first in-repo frame without line numbers or the checkout path", () => {
    expect(topRepoFrame({ stack })).toBe(
      "core/catalog-backend/src/service.ts:computeThing",
    );
  });
  it("is stable across checkout locations", () => {
    const other = stack.replaceAll("/Users/alice/work/checkstack", "/srv/app");
    expect(topRepoFrame({ stack: other })).toBe(topRepoFrame({ stack }));
  });
  it("reads installed first-party packages", () => {
    expect(
      topRepoFrame({
        stack: "Error\n    at run (/app/node_modules/@checkstack/x-backend/src/a.ts:1:2)",
      }),
    ).toBe("@checkstack/x-backend/src/a.ts:run");
  });
  it("returns undefined when nothing is in-repo", () => {
    expect(topRepoFrame({ stack: "Error\n    at x (/node_modules/other/i.js:1:1)" })).toBeUndefined();
  });
});

describe("fingerprintError", () => {
  it("contains no message, path or stack text", () => {
    const error = new TypeError("customer acme-corp password=hunter2");
    error.stack = stack;
    const fingerprint = fingerprintError({ error, pluginId: "catalog" });
    expect(fingerprint.errorClass).toBe("TypeError");
    expect(fingerprint.pluginId).toBe("catalog");
    expect(fingerprint.locationHash).toMatch(/^[0-9a-f]{16}$/);
    expect(fingerprint.locationHash).toBe(
      hashLocation({ location: "core/catalog-backend/src/service.ts:computeThing" }),
    );
    const serialized = JSON.stringify(fingerprint);
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("acme");
    expect(serialized).not.toContain("alice");
  });

  it("falls back for non-errors, odd classes and bad plugin ids", () => {
    expect(fingerprintError({ error: "boom", pluginId: undefined })).toEqual({
      errorClass: "Error",
      locationHash: hashLocation({ location: "unknown" }),
      pluginId: "unknown",
    });
    class Weird extends Error {}
    Object.defineProperty(Weird, "name", { value: "has spaces & symbols" });
    expect(fingerprintError({ error: new Weird("x"), pluginId: "Bad Id!" })).toMatchObject({
      errorClass: "Error",
      pluginId: "unknown",
    });
  });

  it("never throws on a hostile object", () => {
    const hostile = {
      get stack(): string {
        throw new Error("nope");
      },
    };
    expect(() => fingerprintError({ error: hostile, pluginId: "x" })).not.toThrow();
  });
});

describe("error class allowlist", () => {
  it("reports a plugin-defined error class as plain Error", () => {
    class AcmeBillingError extends Error {}
    expect(
      fingerprintError({ error: new AcmeBillingError("x"), pluginId: "catalog" }).errorClass,
    ).toBe("Error");
    expect(fingerprintError({ error: new RangeError("x"), pluginId: "catalog" }).errorClass).toBe(
      "RangeError",
    );
  });
});

describe("sanitizeFingerprint", () => {
  const firstParty = createFirstPartyMatcher({ pluginIds: ["catalog"] });
  const fingerprint = { errorClass: "TypeError", locationHash: "0123456789abcdef", pluginId: "catalog" };

  it("keeps a first-party plugin and an allowlisted class", () => {
    expect(sanitizeFingerprint({ fingerprint, firstParty })).toEqual(fingerprint);
  });
  it("hides third-party plugin ids and unknown classes", () => {
    expect(
      sanitizeFingerprint({
        fingerprint: { ...fingerprint, errorClass: "AcmeBillingError", pluginId: "acme-billing" },
        firstParty,
      }),
    ).toEqual({ ...fingerprint, errorClass: "Error", pluginId: "unknown" });
  });
  it("hides every plugin id while the first-party set is unknown", () => {
    expect(
      sanitizeFingerprint({
        fingerprint,
        firstParty: createFirstPartyMatcher({ pluginIds: [] }),
      }).pluginId,
    ).toBe("unknown");
  });
});
