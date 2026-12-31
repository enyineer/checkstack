import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { LEGACY_BACKEND_IDS } from "../core/secrets-backend/src/backend-config-store";
import { LOCAL_SECRET_BACKEND_ID } from "../plugins/secrets-backend-local/src/store";
import { VAULT_SECRET_BACKEND_ID } from "../plugins/secrets-backend-vault/src/index-store";
import { LOCAL_ADAPTER_ID } from "../plugins/storage-local-backend/src/plugin-metadata";
import { POSTGRES_ADAPTER_ID } from "../plugins/storage-postgres-backend/src/plugin-metadata";
import { S3_ADAPTER_ID } from "../plugins/storage-s3-backend/src/plugin-metadata";

/**
 * Guards for the qualified ids of the secrets backends and the storage
 * adapters. Both ids are PERSISTED (the active secret backend in the settings
 * row, the adapter on every stored object and in the saved settings), so:
 *
 * 1. a built-in's id is `<pluginId>.<legacyId>` and the migration that rewrote
 *    the legacy rows names exactly that id (a constant that drifts from its
 *    migration orphans stored data);
 * 2. the platform never special-cases a built-in by id: the default backend and
 *    the default adapter of a size class are DECLARED by capability.
 */
const ROOT = path.join(import.meta.dir, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

describe("storage adapter ids", () => {
  const migration = read(
    "core/storage-backend/drizzle/0001_qualify_adapter_ids.sql",
  );
  const builtIns = [
    { legacy: "postgres", id: POSTGRES_ADAPTER_ID, plugin: "storage-postgres" },
    { legacy: "local", id: LOCAL_ADAPTER_ID, plugin: "storage-local" },
    { legacy: "s3", id: S3_ADAPTER_ID, plugin: "storage-s3" },
  ];

  test.each(builtIns)(
    "$legacy is qualified as $plugin.$legacy",
    ({ id, plugin, legacy }) => {
      expect(id).toBe(`${plugin}.${legacy}`);
    },
  );

  test("the migration does not reach into another schema (a plugin migration runs on a strict search_path)", () => {
    expect(migration).not.toContain("plugin_configs");
    expect(migration).not.toMatch(/"public"\./);
  });

  test.each(builtIns)(
    "the migration rewrites every stored $legacy id of the plugin's tables",
    ({ legacy, id }) => {
      // the plugin's own tables: object index, move target, pod report. (The saved
      // settings live in the platform config table and are renamed by the plugin on
      // start: `migrateLegacyIds`, tested in core/storage-backend.)
      for (const needle of [
        `UPDATE "storage_object" SET "adapter_id" = '${id}' WHERE "adapter_id" = '${legacy}'`,
        `UPDATE "storage_move" SET "target" = '${id}' WHERE "target" = '${legacy}'`,
        `UPDATE "storage_pod_report" SET "adapter_id" = '${id}' WHERE "adapter_id" = '${legacy}'`,
      ]) {
        expect(migration).toContain(needle);
      }
    },
  );
});

describe("secret backend ids", () => {
  test("the legacy ids of the built-in backends map to their qualified ids", () => {
    expect(LEGACY_BACKEND_IDS).toEqual({
      local: LOCAL_SECRET_BACKEND_ID,
      vault: VAULT_SECRET_BACKEND_ID,
    });
    expect(LOCAL_SECRET_BACKEND_ID).toBe("secrets-backend-local.local");
    expect(VAULT_SECRET_BACKEND_ID).toBe("secrets-backend-vault.vault");
  });
});

describe("the platform names no built-in backend or adapter id", () => {
  /** Platform packages that must stay ignorant of the built-ins they host. */
  const PLATFORM_SOURCES = [
    "core/secrets-backend/src/**/*.ts",
    "core/secrets-common/src/**/*.ts",
    "core/storage-backend/src/**/*.ts",
    "core/storage-backend-api/src/**/*.ts",
    "core/storage-common/src/**/*.ts",
  ];
  /**
   * The settings migration names the legacy secret backend ids (it IS the
   * migration); the storage settings page lists "s3" among its SEARCH keywords.
   */
  const ALLOWED = new Set([
    "core/secrets-backend/src/backend-config-store.ts",
    "core/storage-common/src/settings.ts",
  ]);
  const BUILT_IN_ID = /["'](?:postgres|local|vault|s3)["']/;

  test("no source compares against or defaults to a built-in id", async () => {
    const hits: string[] = [];
    for (const pattern of PLATFORM_SOURCES) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (
          /\.(test|it\.test)\.ts$/.test(file) ||
          file.includes("/testing/") ||
          file.includes("/test-support/")
        )
          continue;
        if (ALLOWED.has(file)) continue;
        for (const [index, line] of read(file).split("\n").entries()) {
          const trimmed = line.trim();
          if (
            trimmed.startsWith("*") ||
            trimmed.startsWith("/*") ||
            trimmed.startsWith("//")
          )
            continue;
          const code = line.replace(/\/\/.*$/, "");
          if (BUILT_IN_ID.test(code))
            hits.push(`${file}:${index + 1}: ${line.trim()}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
