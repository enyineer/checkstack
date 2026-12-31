import { describe, expect, it } from "bun:test";
import { Versioned, type Text } from "@checkstack/common";
import { z } from "zod";
import type { AuthStrategy, AuthStrategyExtensionPoint } from "./index";

describe("authStrategyExtensionPoint", () => {
  it("infers the config type from the definition, inline", async () => {
    let outcome: Promise<{ ok: boolean; message: Text }> | undefined;
    const point: AuthStrategyExtensionPoint = {
      register<TConfig>(strategy: AuthStrategy<TConfig>) {
        outcome = strategy.testConnection?.({
          config: strategy.config.validate({ host: "ldap.example" }),
        });
      },
    };

    // `config.host` compiles only when `register` is generic over the config.
    point.register({
      id: "directory",
      label: "Directory",
      kind: "external",
      config: new Versioned({ version: 1, schema: z.object({ host: z.string() }) }),
      testConnection: async ({ config }) => ({
        ok: config.host.startsWith("ldap"),
        message: config.host,
      }),
    });

    expect(await outcome).toEqual({ ok: true, message: "ldap.example" });
  });
});
