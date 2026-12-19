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
import { createFakeSecretBackend, TEST_PLUGIN_ID, testBackendId } from "./testing/fake-backend";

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
  registry.register({ backend: createFakeSecretBackend({ localId: "local", isDefault: true }), owner: { pluginId: TEST_PLUGIN_ID } });
  registry.register({
    backend: createFakeSecretBackend({
      localId: "external",
      write: false,
      connection: { form, configure: async () => {}, load: async () => undefined },
    }),
    owner: { pluginId: TEST_PLUGIN_ID },
  });
  const validator = createBackendConfigValidator({ backends: registry });

  it("covers the secrets backend registry and only configurable backends", () => {
    expect(validator.registry).toBe(secretsBackendRegistry);
    expect(validator.typeIds()).toEqual([testBackendId("external")]);
    expect(validator.schemaOf({ typeId: testBackendId("local") })).toBeUndefined();
  });

  it("validates against the backend's form", () => {
    const schema = validator.schemaOf({ typeId: testBackendId("external") });
    expect(schema?.safeParse({ address: "https://a.example", token: "t" }).success).toBe(true);
    expect(schema?.safeParse({ address: "nope", token: "t" }).success).toBe(false);
  });
});
