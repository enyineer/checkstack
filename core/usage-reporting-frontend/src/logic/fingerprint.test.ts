import { describe, expect, it } from "bun:test";
import { RecordClientErrorsInputSchema } from "@checkstack/usage-reporting-common";
import {
  ClientErrorBatcher,
  errorClassOf,
  errorOfErrorEvent,
  fingerprintClientError,
  hashLocation,
  locationText,
  parseTopFrame,
  pluginIdFromPath,
  stripBundleHash,
} from "./fingerprint";

const ORIGIN = "https://checkstack.example.com";

const V8_STACK = `TypeError: Cannot read properties of undefined (reading 'name')
    at renderRow (${ORIGIN}/assets/plugins/%40checkstack/catalog-frontend/assets/SystemList-Dk3jf92x.js?v=3:12:34)
    at Object.react_stack_bottom_frame (${ORIGIN}/assets/vendor-AbCdEf12.js:5:6)`;

const FIREFOX_STACK = `renderRow@${ORIGIN}/assets/plugins/%40checkstack/catalog-frontend/assets/SystemList-Dk3jf92x.js:12:34
react_stack_bottom_frame@${ORIGIN}/assets/vendor-AbCdEf12.js:5:6`;

describe("parseTopFrame", () => {
  it("reads the first V8 frame and strips query, line and column", () => {
    expect(parseTopFrame({ stack: V8_STACK })).toEqual({
      origin: ORIGIN,
      file: "/assets/plugins/%40checkstack/catalog-frontend/assets/SystemList-Dk3jf92x.js",
      fn: "renderRow",
    });
  });

  it("reads Gecko and JavaScriptCore frames", () => {
    expect(parseTopFrame({ stack: FIREFOX_STACK })?.fn).toBe("renderRow");
  });

  it("handles a frame without a function name", () => {
    const stack = `Error: x\n    at ${ORIGIN}/assets/app.js:1:2`;
    expect(parseTopFrame({ stack })).toEqual({
      origin: ORIGIN,
      file: "/assets/app.js",
      fn: "<anonymous>",
    });
  });

  it("returns undefined without a usable frame", () => {
    expect(parseTopFrame({ stack: undefined })).toBeUndefined();
    expect(parseTopFrame({ stack: "Error: boom" })).toBeUndefined();
    expect(
      parseTopFrame({ stack: "Error: x\n    at <anonymous>:1:2" }),
    ).toBeUndefined();
  });
});

describe("stripBundleHash and pluginIdFromPath", () => {
  it("drops the content hash so a rebuild keeps the fingerprint", () => {
    expect(stripBundleHash({ file: "/assets/SystemList-Dk3jf92x.js" })).toBe(
      "/assets/SystemList.js",
    );
    expect(stripBundleHash({ file: "/assets/app.js" })).toBe("/assets/app.js");
  });

  it("drops a plugin remote's version segment so a release keeps the fingerprint", () => {
    expect(
      stripBundleHash({
        file: "/assets/plugins/%40checkstack/catalog-frontend/%401.4.0/assets/SystemList-Dk3jf92x.js",
      }),
    ).toBe("/assets/plugins/%40checkstack/catalog-frontend/assets/SystemList.js");
    expect(
      stripBundleHash({ file: "/assets/plugins/widget/@2.0.0/assets/a.js" }),
    ).toBe("/assets/plugins/widget/assets/a.js");
  });

  it("maps a first-party plugin bundle to its plugin id", () => {
    expect(
      pluginIdFromPath({
        file: "/assets/plugins/%40checkstack/catalog-frontend/assets/a.js",
      }),
    ).toBe("catalog");
    expect(
      pluginIdFromPath({ file: "/src/core/healthcheck-frontend/src/x.tsx" }),
    ).toBe("healthcheck");
  });

  it("never names a third-party plugin or an unknown bundle", () => {
    expect(
      pluginIdFromPath({ file: "/assets/plugins/acme-secret-frontend/a.js" }),
    ).toBe("unknown");
    expect(pluginIdFromPath({ file: "/assets/index-AbCdEf12.js" })).toBe(
      "unknown",
    );
  });
});

describe("hashing", () => {
  it("is 16 hex chars and stable", async () => {
    const first = await hashLocation({ text: "a.js:fn" });
    expect(first).toMatch(/^[0-9a-f]{16}$/);
    expect(await hashLocation({ text: "a.js:fn" })).toBe(first);
    expect(await hashLocation({ text: "a.js:other" })).not.toBe(first);
  });

  it("matches the known SHA-256 prefix", async () => {
    // sha256("abc") = ba7816bf8f01cfea414140de5dae2223...
    expect(await hashLocation({ text: "abc" })).toBe("ba7816bf8f01cfea");
  });

  it("hashes file and function only, so origin, hash and line do not matter", async () => {
    const a = parseTopFrame({ stack: V8_STACK });
    const b = parseTopFrame({
      stack: V8_STACK.replace(ORIGIN, "https://other.example.org").replace(
        "Dk3jf92x",
        "ZZZZZZZZ",
      ).replace(":12:34", ":99:1"),
    });
    expect(locationText({ frame: a })).toBe(locationText({ frame: b }));
  });
});

describe("errorClassOf", () => {
  it("uses the constructor name and never the message", () => {
    expect(errorClassOf({ error: new TypeError("secret") })).toBe("TypeError");
  });

  it("falls back for unsafe names and non-errors", () => {
    const odd = Object.assign(new Error("x"), { name: "Bad Name!" });
    expect(errorClassOf({ error: odd })).toBe("Error");
    expect(errorClassOf({ error: "a string" })).toBe("NonError");
    expect(errorClassOf({ error: undefined })).toBe("NonError");
  });
});

describe("fingerprintClientError", () => {
  it("returns class, hash and plugin and nothing else", async () => {
    const error = Object.assign(new TypeError("customer-acme is down"), {
      stack: V8_STACK,
    });
    const fingerprint = await fingerprintClientError({
      error,
      ownOrigin: ORIGIN,
    });
    expect(fingerprint).toEqual({
      errorClass: "TypeError",
      locationHash: expect.stringMatching(/^[0-9a-f]{16}$/),
      pluginId: "catalog",
    });
    expect(JSON.stringify(fingerprint)).not.toContain("acme");
    expect(
      RecordClientErrorsInputSchema.safeParse({
        errors: [{ ...fingerprint, count: 1 }],
      }).success,
    ).toBe(true);
  });

  it("skips errors thrown by code from another origin", async () => {
    const error = Object.assign(new Error("x"), {
      stack: "Error: x\n    at f (chrome-extension://abc/content.js:1:2)",
    });
    expect(
      await fingerprintClientError({ error, ownOrigin: ORIGIN }),
    ).toBeUndefined();
    const third = Object.assign(new Error("x"), {
      stack: "Error: x\n    at f (https://cdn.ads.example/x.js:1:2)",
    });
    expect(
      await fingerprintClientError({ error: third, ownOrigin: ORIGIN }),
    ).toBeUndefined();
  });

  it("still fingerprints an error without a stack", async () => {
    const result = await fingerprintClientError({
      error: "boom",
      ownOrigin: ORIGIN,
    });
    expect(result).toMatchObject({ errorClass: "NonError", pluginId: "unknown" });
  });
});

describe("ClientErrorBatcher", () => {
  const fingerprint = {
    errorClass: "TypeError",
    locationHash: "0123456789abcdef",
    pluginId: "catalog",
  };

  it("dedupes and counts identical fingerprints", () => {
    const batcher = new ClientErrorBatcher();
    batcher.record({ fingerprint });
    batcher.record({ fingerprint });
    batcher.record({
      fingerprint: { ...fingerprint, errorClass: "RangeError" },
    });
    expect(batcher.drain()).toEqual({
      errors: [
        { ...fingerprint, count: 2 },
        { ...fingerprint, errorClass: "RangeError", count: 1 },
      ],
    });
    expect(batcher.pending).toBe(false);
    expect(batcher.drain()).toBeUndefined();
  });

  it("bounds distinct fingerprints against an error storm", () => {
    const batcher = new ClientErrorBatcher(3);
    for (let index = 0; index < 10; index += 1) {
      batcher.record({
        fingerprint: { ...fingerprint, locationHash: `${index}`.padStart(16, "0") },
      });
    }
    expect(batcher.drain()?.errors).toHaveLength(3);
  });

  it("keeps entries beyond the batch cap for the next drain", () => {
    const batcher = new ClientErrorBatcher(500);
    for (let index = 0; index < 55; index += 1) {
      batcher.record({
        fingerprint: { ...fingerprint, locationHash: `${index}`.padStart(16, "0") },
      });
    }
    expect(batcher.drain()?.errors).toHaveLength(50);
    expect(batcher.drain()?.errors).toHaveLength(5);
  });
});

describe("errorOfErrorEvent", () => {
  it("skips an event without an error object (cross-origin Script error)", () => {
    expect(errorOfErrorEvent({ event: { error: undefined } })).toBeUndefined();
    expect(errorOfErrorEvent({ event: { error: null } })).toBeUndefined();
    expect(errorOfErrorEvent({ event: {} })).toBeUndefined();
  });
  it("passes a real error through", () => {
    const error = new TypeError("x");
    expect(errorOfErrorEvent({ event: { error } })).toEqual({ error });
  });
});

describe("error class allowlist", () => {
  it("folds a plugin-defined class to Error", () => {
    class AcmeBillingError extends Error {
      override name = "AcmeBillingError";
    }
    expect(errorClassOf({ error: new AcmeBillingError("x") })).toBe("Error");
    expect(errorClassOf({ error: new RangeError("x") })).toBe("RangeError");
  });
});
