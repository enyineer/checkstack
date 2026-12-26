import { beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ConfigServiceImpl } from "../core/backend/src/services/config-service";
import {
  isEncrypted,
  createSettingsService,
} from "../core/backend-api/src/host";
import type { SafeDatabase } from "../core/backend-api/src/index";
import type { Logger } from "../core/common/src/index";
import { backendConfigSettings } from "../core/secrets-backend/src/backend-config-store";
import { ldapStrategy } from "../plugins/auth-ldap-backend/src/index";
import type { SecretAuditResult } from "./lib/secret-schema-audit";

/**
 * SECURITY: a `secret()` is safe wherever a schema puts it. The LDAP CA
 * (`tlsOptions.ca`, behind a `.default()`) and the legacy Vault credential of
 * the secrets plugin (behind an `.optional()`) were stored in the clear and
 * returned by reads, because the encrypting walk and the redacting walk each
 * looked only as deep as they had been taught to.
 */

describe("every config schema with a secret", () => {
  let audit: SecretAuditResult;
  beforeAll(async () => {
    const child = Bun.spawn(["bun", "scripts/lib/secret-schema-audit.ts"], {
      cwd: path.join(import.meta.dir, ".."),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [output, errors] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    const line = output.split("\n").findLast((text) => text.startsWith('{"checked"'));
    if (!line) throw new Error(`The audit did not finish:\n${errors.slice(-3000)}`);
    audit = JSON.parse(line) as SecretAuditResult;
  }, 120_000);

  it("encrypts, redacts and keeps every secret, and marks it for the form", () => {
    expect(audit.problems).toEqual([]);
  });

  it("really covers the shipped schemas", () => {
    expect(audit.checked.length).toBeGreaterThan(40);
    expect(audit.nested.some((label) => label.startsWith("auth-ldap"))).toBe(true);
    expect(audit.nested.some((label) => label.includes("backendConfigSettings"))).toBe(true);
  });
});

interface Row {
  pluginId: string;
  configId: string;
  data: { version: number; pluginId: string; data: Record<string, unknown> };
}

/** Rows written by the REAL code of that release (`bun gen.ts` in a checkout of the tag). */
const rowsOf = (release: string): Row[] =>
  JSON.parse(
    readFileSync(
      path.join(import.meta.dir, `fixtures/plugin-configs/plugin-configs.${release}.json`),
      "utf8",
    ),
  ) as Row[];

const logger: Logger = { info() {}, warn() {}, error() {}, debug() {} };

/** One stored row that a read and an upsert go through. */
function dbOver(row: { data: unknown }): SafeDatabase<Record<string, unknown>> {
  const chain = {
    from() {
      return this;
    },
    where() {
      return this;
    },
    limit: async () => [structuredClone(row)],
  };
  return {
    select: () => chain,
    insert: () => ({
      values: (value: { data: unknown }) => {
        row.data = value.data;
        return { onConflictDoUpdate: async () => {} };
      },
    }),
  } as unknown as SafeDatabase<Record<string, unknown>>;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

for (const release of ["v0.149.0", "v1.0.0-rc.18"]) {
  describe(`configs stored by ${release}`, () => {
    beforeAll(() => {
      process.env.ENCRYPTION_MASTER_KEY = "0123456789abcdef".repeat(4);
    });
    const CA = "fixture-ca";
    const VAULT = "fixture-vault-token";

    it("holds the LDAP CA and the Vault credential in the clear (what is repaired)", () => {
      const text = JSON.stringify(rowsOf(release));
      expect(text).toContain(CA);
      expect(text).toContain(VAULT);
    });

    it("reads the LDAP config, hides its CA and encrypts it without a save", async () => {
      const row = rowsOf(release).find((candidate) => candidate.configId === "ldap");
      if (!row) throw new Error("fixture row missing");
      const service = new ConfigServiceImpl("auth", dbOver(row), logger, { reencryptDelayMs: 0 });
      const { config } = ldapStrategy;

      const redacted = await service.getRedacted({ id: "ldap", config });
      expect(JSON.stringify(redacted)).not.toContain(CA);
      expect(JSON.stringify(redacted)).not.toContain("fixture-bind-password");
      await settle();

      expect(JSON.stringify(row.data)).not.toContain(CA);
      const { tlsOptions } = row.data.data as { tlsOptions: { ca: string } };
      expect(isEncrypted(tlsOptions.ca)).toBe(true);
      const value = await service.get({ id: "ldap", config });
      expect(value?.tlsOptions.ca).toContain(CA);
      expect(value?.bindPassword).toBe("fixture-bind-password");
    });

    it("keeps the CA when the redacted LDAP config is saved again", async () => {
      const row = rowsOf(release).find((candidate) => candidate.configId === "ldap");
      if (!row) throw new Error("fixture row missing");
      const service = new ConfigServiceImpl("auth", dbOver(row), logger);
      const { config } = ldapStrategy;
      const redacted = await service.getRedacted({ id: "ldap", config });
      await service.set({ id: "ldap", config, data: redacted as never });
      expect((await service.get({ id: "ldap", config }))?.tlsOptions.ca).toContain(CA);
    });

    it("hides and encrypts the legacy Vault credential of the secrets plugin", async () => {
      const row = rowsOf(release).find((candidate) => candidate.configId === "backend-config");
      if (!row) throw new Error("fixture row missing");
      const settings = createSettingsService({
        config: new ConfigServiceImpl("secrets", dbOver(row), logger, { reencryptDelayMs: 0 }),
      });
      const redacted = await settings.findRedacted(backendConfigSettings);
      expect(redacted?.vault?.address).toBe("https://vault.example.com");
      expect(JSON.stringify(redacted)).not.toContain(VAULT);
      await settle();
      expect(JSON.stringify(row.data)).not.toContain(VAULT);
      expect((await settings.find(backendConfigSettings))?.vault?.credential).toBe(VAULT);
    });
  });
}
