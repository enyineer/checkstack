import { describe, it, expect, mock } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { AuthStrategy } from "@checkstack/auth-backend-api";
import {
  assertStrategyIdOwned,
  createAuthStrategyRegistry,
} from "./strategy-registry";

const config = (version = 1) =>
  new Versioned({
    version,
    schema: z.object({
      enabled: z.boolean().default(true).describe("Enabled"),
    }),
  });

const strategy = (
  id: string,
  overrides: Partial<AuthStrategy<unknown>> = {},
): AuthStrategy<unknown> => ({
  id,
  kind: "external",
  label: id,
  config: config(),
  clientFlow: { type: "redirect", target: "/x" },
  ...overrides,
});

describe("assertStrategyIdOwned", () => {
  it("accepts an id qualified by the contributing plugin", () => {
    expect(() =>
      assertStrategyIdOwned({ id: "acme-sso.oidc", pluginId: "acme-sso" }),
    ).not.toThrow();
  });

  it("accepts a legacy id only from its own plugin", () => {
    expect(() =>
      assertStrategyIdOwned({ id: "github", pluginId: "auth-github" }),
    ).not.toThrow();
    expect(() =>
      assertStrategyIdOwned({ id: "github", pluginId: "auth-evil" }),
    ).toThrow(/reserved for plugin 'auth-github'/);
  });

  it("refuses an unqualified third-party id and another plugin's namespace", () => {
    expect(() =>
      assertStrategyIdOwned({ id: "okta", pluginId: "auth-okta" }),
    ).toThrow(/must be qualified as "auth-okta\.<id>"/);
    expect(() =>
      assertStrategyIdOwned({ id: "auth-github.x", pluginId: "auth-evil" }),
    ).toThrow(/must be qualified/);
  });
});

describe("createAuthStrategyRegistry", () => {
  it("registers strategies in order and looks them up", () => {
    const registry = createAuthStrategyRegistry();
    registry.register({
      strategy: strategy("a.one"),
      owner: { pluginId: "a" },
    });
    registry.register({
      strategy: strategy("b.one"),
      owner: { pluginId: "b" },
    });
    expect(registry.list().map((s) => s.id)).toEqual(["a.one", "b.one"]);
    expect(registry.get({ id: "b.one" })?.id).toBe("b.one");
    expect(registry.ownedBy({ pluginId: "a" }).map((s) => s.id)).toEqual([
      "a.one",
    ]);
  });

  it("throws on a duplicate id, naming both plugins", () => {
    const registry = createAuthStrategyRegistry();
    registry.register({
      strategy: strategy("github"),
      owner: { pluginId: "auth-github" },
    });
    expect(() =>
      registry.register({
        strategy: strategy("github"),
        owner: { pluginId: "auth-evil" },
      }),
    ).toThrow(/reserved for plugin 'auth-github'|auth-github.*auth-evil/);
    expect(registry.list()).toHaveLength(1);
  });

  it("removes an uninstalled plugin's strategy only and disposes it", () => {
    const dispose = mock(() => {});
    const registry = createAuthStrategyRegistry();
    registry.register({
      strategy: strategy("a.one", { dispose }),
      owner: { pluginId: "a" },
    });
    registry.register({
      strategy: strategy("b.one"),
      owner: { pluginId: "b" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "a" });
    expect(registry.list().map((s) => s.id)).toEqual(["b.one"]);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("reports a dispose that rejects without failing the removal", async () => {
    const onDisposeError = mock(() => {});
    const registry = createAuthStrategyRegistry({ onDisposeError });
    registry.register({
      strategy: strategy("c.one", {
        dispose: () => Promise.reject(new Error("pool stuck")),
      }),
      owner: { pluginId: "c" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "c" });
    await Promise.resolve();
    await Promise.resolve();
    expect(registry.get({ id: "c.one" })).toBeUndefined();
    expect(onDisposeError).toHaveBeenCalledTimes(1);
  });

  it("enforces what each kind must declare", () => {
    const registry = createAuthStrategyRegistry();
    expect(() =>
      registry.register({
        strategy: strategy("d.one", { kind: "oauth" }),
        owner: { pluginId: "d" },
      }),
    ).toThrow(/must implement oauth|oauth/);
    expect(() =>
      registry.register({
        strategy: strategy("d.two", { clientFlow: undefined }),
        owner: { pluginId: "d" },
      }),
    ).toThrow(/must declare a clientFlow/);
    expect(() =>
      registry.register({
        strategy: strategy("d.three", { kind: "local-credential" }),
        owner: { pluginId: "d" },
      }),
    ).toThrow(/id "credential"/);
  });

  it("allows only one local-credential strategy", () => {
    const registry = createAuthStrategyRegistry();
    const password = strategy("credential", {
      kind: "local-credential",
      clientFlow: undefined,
    });
    registry.register({
      strategy: password,
      owner: { pluginId: "auth-credential" },
    });
    expect(registry.localCredential()?.id).toBe("credential");
    expect(() =>
      registry.register({
        strategy: password,
        owner: { pluginId: "auth-other" },
      }),
    ).toThrow(/only one strategy may have kind "local-credential"/);
  });

  it("rejects a config with a required field and no default", () => {
    const registry = createAuthStrategyRegistry();
    expect(() =>
      registry.register({
        strategy: strategy("e.one", {
          config: new Versioned({
            version: 1,
            schema: z.object({ url: z.string().describe("Url") }),
          }),
        }),
        owner: { pluginId: "e" },
      }),
    ).toThrow(/Failed to register authentication strategy "e.one"/);
  });
});
