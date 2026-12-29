import { describe, expect, test } from "bun:test";
import { SetRegistryConfigInputSchema } from "@checkstack/script-packages-common";
import { applyRegistryConfig } from "./registry-config-update";
import { resolveRegistryRequestConfig } from "./registry-request-config";
import { getPackageVersions } from "./registry-client";
import { renderNpmrc } from "./npmrc";
import type { RegistryTokenStore } from "./registry-token";
import { startStubRegistry } from "./testing/stub-registry";

function makeTokens() {
  const values = new Map<string, string>();
  const key = (scope?: string) => `ref:${scope ?? "main"}`;
  const registryToken: RegistryTokenStore = {
    store: async ({ token, scope }) => {
      values.set(key(scope), token);
      return key(scope);
    },
    clear: async ({ scope } = {}) => {
      values.delete(key(scope));
    },
    resolve: async (ref) => (ref ? values.get(ref) : undefined),
  };
  return { values, registryToken };
}

const stored = {
  registryUrl: "https://npm.acme.com/npm/",
  authSecretRef: "ref:main",
  scopedRegistries: [
    {
      scope: "@acme",
      registryUrl: "https://pkg.acme.com/",
      authSecretRef: "ref:@acme",
    },
  ],
};

describe("applyRegistryConfig", () => {
  const apply = (input: Parameters<typeof applyRegistryConfig>[0]["input"]) => {
    const tokens = makeTokens();
    tokens.values.set("ref:main", "MAIN").set("ref:@acme", "ACME");
    return {
      ...tokens,
      change: applyRegistryConfig({
        stored,
        input,
        registryToken: tokens.registryToken,
      }),
    };
  };

  test("refuses to keep a token for another address", async () => {
    await expect(
      apply({ registryUrl: "https://evil.example/" }).change,
    ).rejects.toThrow(/access token of the npm registry again/);
    await expect(
      apply({ registryUrl: "https://npm.acme.com:8443/npm/" }).change,
    ).rejects.toThrow();
    await expect(
      apply({ registryUrl: "https://npm.acme.com/other/" }).change,
    ).rejects.toThrow();
    await expect(
      apply({
        scopedRegistries: [
          { scope: "@acme", registryUrl: "https://evil.example/" },
        ],
      }).change,
    ).rejects.toThrow(/access token of @acme again/);
  });

  test("accepts the same address written differently, a new token and a cleared one", async () => {
    expect(
      await apply({ registryUrl: "https://NPM.acme.com:443/npm" }).change,
    ).toEqual({
      registryUrl: "https://NPM.acme.com:443/npm",
      scopedRegistries: undefined,
      ignoreScripts: undefined,
    });
    const moved = apply({ registryUrl: "https://b.example/", authToken: "B" });
    expect(await moved.change).toMatchObject({ authSecretRef: "ref:main" });
    expect(moved.values.get("ref:main")).toBe("B");
    const cleared = apply({ registryUrl: "https://b.example/", authToken: "" });
    expect(await cleared.change).toMatchObject({ authSecretRef: null });
    expect(cleared.values.has("ref:main")).toBe(false);
  });

  test("keeps, replaces and removes the tokens of scoped registries", async () => {
    const { change, values } = apply({
      scopedRegistries: [
        { scope: "@acme", registryUrl: "https://pkg.acme.com" },
        { scope: "@new", registryUrl: "https://new.example/", authToken: "N" },
      ],
    });
    expect((await change).scopedRegistries).toEqual([
      {
        scope: "@acme",
        registryUrl: "https://pkg.acme.com",
        authSecretRef: "ref:@acme",
      },
      {
        scope: "@new",
        registryUrl: "https://new.example/",
        authSecretRef: "ref:@new",
      },
    ]);
    expect(values.get("ref:@new")).toBe("N");

    const removed = apply({ scopedRegistries: [] });
    expect((await removed.change).scopedRegistries).toEqual([]);
    expect(removed.values.has("ref:@acme")).toBe(false);
  });
});

describe("registry tokens on the wire", () => {
  test("the main token goes to its own host only, for lookups and installs", async () => {
    const main = await startStubRegistry({
      packages: [{ name: "a", version: "1.0.0" }],
    });
    const other = await startStubRegistry({
      packages: [
        { name: "@open/a", version: "1.0.0" },
        { name: "@acme/a", version: "1.0.0" },
      ],
    });
    try {
      const { registryToken } = makeTokens();
      const registry = await resolveRegistryRequestConfig({
        registry: {
          get: async () => ({ registryUrl: main.url }),
          authSecretRef: () => registryToken.store({ token: "MAIN" }),
          scopedRegistries: async () => [
            { scope: "@same", registryUrl: `${main.url}same/` },
            { scope: "@open", registryUrl: other.url },
            {
              scope: "@acme",
              registryUrl: other.url,
              authSecretRef: await registryToken.store({
                token: "ACME",
                scope: "@acme",
              }),
            },
          ],
        },
        registryToken,
        logger: { debug() {}, info() {}, warn() {}, error() {} },
      });
      expect(registry.scopedRegistries.map((s) => s.authToken)).toEqual([
        "MAIN",
        undefined,
        "ACME",
      ]);
      await getPackageVersions({ registry, name: "a" });
      await getPackageVersions({ registry, name: "@open/a" });
      await getPackageVersions({ registry, name: "@acme/a" });
      expect(main.requests.map((r) => r.authorization)).toEqual([
        "Bearer MAIN",
      ]);
      expect(other.requests.map((r) => r.authorization)).toEqual([
        null,
        "Bearer ACME",
      ]);
      expect(renderNpmrc(registry).match(/MAIN/g)).toHaveLength(2);
    } finally {
      await main.stop();
      await other.stop();
    }
  });
});

describe("SetRegistryConfigInputSchema", () => {
  test("refuses values that would change the meaning of .npmrc", () => {
    for (const input of [
      { authToken: "${DATABASE_URL}" },
      { authToken: "a\nregistry=https://b.example/" },
      { registryUrl: "https://b.example/${DATABASE_URL}" },
      { registryUrl: "file:///etc/" },
      {
        scopedRegistries: [
          { scope: "@a", registryUrl: "https://a.example/$X" },
        ],
      },
    ]) {
      expect(SetRegistryConfigInputSchema.safeParse(input).success).toBe(false);
    }
    expect(
      SetRegistryConfigInputSchema.safeParse({
        registryUrl: "http://localhost:4873/npm/",
        authToken: "",
      }).success,
    ).toBe(true);
  });
});
