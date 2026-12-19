/**
 * Contract test: an auth strategy's stored config is a `Versioned`, so a
 * strategy declaring `version > 1` MUST come with a COMPLETE, contiguous
 * migration chain from version 1. `Versioned` asserts it at construction (when
 * the strategy module is imported, i.e. at boot), not on the first stale read.
 *
 * The concrete core strategies live in their own plugin packages
 * (`auth-github-backend`, `auth-ldap-backend`, `auth-saml-backend`,
 * `auth-credential-backend`); auth-backend does not depend on them, so they are
 * guarded by the same constructor guard when they build their `config`. This
 * test owns the guard's contract: it accepts a complete chain, bites on a
 * broken one, and a broken strategy can therefore never reach the registry.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import { migrationChain } from "@checkstack/backend-api";

type HostConfig = { host: string };
const passThrough = (fromVersion: number, toVersion: number) => ({
  fromVersion,
  toVersion,
  description: `pass-through ${fromVersion}->${toVersion}`,
  migrate: (data: HostConfig) => data,
});

const schema = z.object({ host: z.string().default("") });

describe("auth strategy migration-chain contract", () => {
  it("accepts a v1 config without migrations and a v>1 config with a complete chain", () => {
    expect(() => new Versioned({ version: 1, schema })).not.toThrow();
    expect(
      () =>
        new Versioned({
          version: 3,
          schema,
          migrations: migrationChain<HostConfig>()
            .step(passThrough(1, 2))
            .step(passThrough(2, 3)),
        }),
    ).not.toThrow();
  });

  it("rejects a v>1 config missing its migrations", () => {
    expect(() => new Versioned({ version: 3, schema })).toThrow(/incomplete/);
  });

  it("rejects a gapped chain", () => {
    expect(
      () =>
        new Versioned({
          version: 3,
          schema,
          migrations: migrationChain<HostConfig>().step(passThrough(1, 2)),
        }),
    ).toThrow(/incomplete: reaches version 2/);
  });

  it("migrates a stored v1 record to the current version on read", async () => {
    const config = new Versioned({
      version: 2,
      schema: z.object({ host: z.string(), port: z.number() }),
      migrations: migrationChain<HostConfig>().step({
        fromVersion: 1,
        toVersion: 2,
        description: "add port",
        migrate: (data: HostConfig) => ({ ...data, port: 389 }),
      }),
    });
    expect(await config.parseAssumingV1({ host: "ldap.example" })).toEqual({
      host: "ldap.example",
      port: 389,
    });
  });
});
