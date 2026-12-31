import { describe, expect, it } from "bun:test";
import {
  backendConfigSettings,
  LEGACY_BACKEND_IDS,
} from "./backend-config-store";

/** A stored version-1 row, the way the old code wrote it. */
const migrate = (data: unknown) =>
  backendConfigSettings.config.parse({ version: 1, data });

describe("backend-config settings migration (v1 -> v2)", () => {
  it("qualifies the stored active backend and last check of the built-in backends", async () => {
    const migrated = await migrate({
      activeBackend: "vault",
      lastCheck: {
        backend: "vault",
        ok: true,
        checkedAt: "2026-01-01T00:00:00.000Z",
        message: "ok",
      },
    });
    expect(migrated.activeBackend).toBe("secrets-backend-vault.vault");
    expect(migrated.lastCheck?.backend).toBe("secrets-backend-vault.vault");
    expect(migrated.lastCheck?.message).toBe("ok");
  });

  it("migrates the default local choice", async () => {
    expect((await migrate({ activeBackend: "local" })).activeBackend).toBe(
      "secrets-backend-local.local",
    );
  });

  it("leaves an id nobody contributed unchanged (it falls back to the default at read time)", async () => {
    expect((await migrate({ activeBackend: "acme" })).activeBackend).toBe(
      "acme",
    );
  });

  it("keeps a legacy nested vault connection round-tripping", async () => {
    const migrated = await migrate({
      activeBackend: "local",
      vault: { address: "https://v.example", mount: "kv", authMethod: "token" },
    });
    expect(migrated.vault).toMatchObject({
      address: "https://v.example",
      mount: "kv",
    });
  });

  it("names every built-in backend id the legacy rows can hold", () => {
    expect(Object.keys(LEGACY_BACKEND_IDS).toSorted()).toEqual([
      "local",
      "vault",
    ]);
  });
});
