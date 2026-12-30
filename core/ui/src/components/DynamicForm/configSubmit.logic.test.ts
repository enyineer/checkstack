import { beforeAll, describe, expect, it } from "bun:test";
import { SECRET_CLEAR_SENTINEL } from "@checkstack/common";
import { loadAjv } from "./ajv-loader";
import { configSaveErrors, prepareConfigSubmit } from "./configSubmit.logic";
import type { JsonSchema } from "./types";

// Ajv / the XML parser load lazily in the app; the app primes them on mount.
beforeAll(async () => {
  await loadAjv();
});

const schema: JsonSchema = {
  type: "object",
  properties: {
    address: { type: "string", format: "uri", title: "Address" },
    retries: { type: "integer", minimum: 1, title: "Retries" },
    token: { type: "string", "x-secret": true, title: "Token" },
  },
  required: ["address", "retries", "token"],
};

describe("prepareConfigSubmit", () => {
  it("reports every invalid field instead of silently doing nothing", () => {
    const result = prepareConfigSubmit({ schema, value: { address: "x", retries: 0 } });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).toSorted()).toEqual(["address", "retries", "token"]);
  });

  it("leaves a blank kept secret out, so the server keeps the stored one", () => {
    const result = prepareConfigSubmit({
      schema,
      value: { address: "https://a.example", retries: 2, token: "" },
      keepExistingSecretFields: ["token"],
    });
    expect(result).toEqual({ ok: true, config: { address: "https://a.example", retries: 2 } });
  });
});

describe("a stored secret with a format that is being removed", () => {
  it("is not reported as badly formatted", () => {
    const withUrl: JsonSchema = {
      type: "object",
      properties: {
        webhookUrl: { type: "string", format: "uri", "x-secret": true, title: "Webhook URL" },
      },
    };
    const removal = { webhookUrl: SECRET_CLEAR_SENTINEL };
    expect(
      prepareConfigSubmit({ schema: withUrl, value: removal, keepExistingSecretFields: ["webhookUrl"] }),
    ).toEqual({ ok: true, config: removal });
    expect(prepareConfigSubmit({ schema: withUrl, value: { webhookUrl: "nope" } }).ok).toBe(false);
  });
});

describe("configSaveErrors", () => {
  it("maps server field issues inline and keeps the rest as the form message", () => {
    const error = Object.assign(new Error("Invalid"), {
      data: {
        code: "CONFIG_VALIDATION",
        issues: [
          { path: ["address"], message: "Not reachable" },
          { path: [], message: "Login failed" },
        ],
      },
    });
    expect(configSaveErrors({ schema, error, fallback: "Failed" })).toEqual({
      fieldErrors: { address: "Not reachable" },
      message: "Login failed",
    });
  });

  it("shows only the field errors when every issue maps", () => {
    const error = { data: { code: "CONFIG_VALIDATION", issues: [{ path: ["retries"], message: "Too small: expected number to be >=1", code: "too_small", origin: "number", minimum: 1 }] } };
    expect(configSaveErrors({ schema, error, fallback: "Failed" })).toEqual({
      fieldErrors: { retries: expect.stringMatching(/^Enter a number|^Enter 1 or more/) },
      message: undefined,
    });
  });

  it("shows any other failure as the form message", () => {
    expect(configSaveErrors({ schema, error: new Error("Unknown type"), fallback: "Failed" })).toEqual({
      fieldErrors: {},
      message: "Unknown type",
    });
    expect(configSaveErrors({ schema, error: 42, fallback: "Failed" }).message).toBe("Failed");
  });
});
