import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { SECRET_CLEAR_SENTINEL, defineForm, field } from "@checkstack/common";
import { secretsBackendRegistry } from "@checkstack/secrets-common";
import {
  createBackendConfigValidator,
  parseBackendConfig,
  secretFieldKeys,
} from "./backend-config-input";
import { createSecretBackendRegistry } from "./secret-backend-registry";

const form = defineForm(
  z.object({
    address: field.text({ label: "Address", format: "url" }),
    token: field.secret({ label: "Token" }),
    mount: field.text({ label: "Mount" }).default("secret"),
  }),
);

describe("parseBackendConfig", () => {
  it("finds the secret fields", () => {
    expect(secretFieldKeys({ form })).toEqual(["token"]);
  });

  it("keeps an omitted or blank required secret, replaces a typed one, clears on the sentinel", () => {
    expect(parseBackendConfig({ form, config: { address: "https://a.example" } })).toEqual({
      ok: true,
      values: { address: "https://a.example", mount: "secret" },
      clearSecrets: [],
    });
    expect(parseBackendConfig({ form, config: { address: "https://a.example", token: "" } })).toMatchObject({
      ok: true,
      values: { address: "https://a.example", mount: "secret" },
    });
    expect(parseBackendConfig({ form, config: { address: "https://a.example", token: "t" } })).toMatchObject({
      ok: true,
      values: { token: "t" },
    });
    expect(
      parseBackendConfig({ form, config: { address: "https://a.example", token: SECRET_CLEAR_SENTINEL } }),
    ).toEqual({ ok: true, values: { address: "https://a.example", mount: "secret" }, clearSecrets: ["token"] });
  });

  it("reports every issue of an invalid config at once", () => {
    const result = parseBackendConfig({ form, config: { address: "nope", mount: 3, token: 5 } });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((issue) => issue.path.join(".")).toSorted()).toEqual([
      "address",
      "mount",
      "token",
    ]);
  });
});

describe("createBackendConfigValidator (AI dry run)", () => {
  const registry = createSecretBackendRegistry();
  registry.register({ id: "local", label: "Local", get: async () => undefined, list: async () => [] });
  registry.register({
    id: "external",
    label: "External",
    get: async () => undefined,
    list: async () => [],
    config: { form, configure: async () => {}, load: async () => undefined },
  });
  const validator = createBackendConfigValidator({ backends: registry });

  it("covers the secrets backend registry and only configurable backends", () => {
    expect(validator.registry).toBe(secretsBackendRegistry);
    expect(validator.typeIds()).toEqual(["external"]);
    expect(validator.schemaOf({ typeId: "local" })).toBeUndefined();
  });

  it("validates against the backend's form", () => {
    const schema = validator.schemaOf({ typeId: "external" });
    expect(schema?.safeParse({ address: "https://a.example", token: "t" }).success).toBe(true);
    expect(schema?.safeParse({ address: "nope", token: "t" }).success).toBe(false);
  });
});
