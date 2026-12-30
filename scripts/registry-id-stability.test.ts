import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { captureBuiltins } from "./lib/capture-builtins.ts";
import { auditConfigBounds } from "../core/backend-api/src/config-audit.ts";
import baseline from "./registry-id-stability.snapshot.json";
import { InMemoryCachePlugin } from "../plugins/cache-memory-backend/src/plugin.ts";
import { RedisCachePlugin } from "../plugins/cache-redis-backend/src/plugin.ts";
import { InMemoryQueuePlugin } from "../plugins/queue-memory-backend/src/plugin.ts";
import { BullMQPlugin } from "../plugins/queue-bullmq-backend/src/plugin.ts";
import { findabilitySettings } from "../core/navigation-common/src/findability-settings.ts";
import { queueLagThresholds } from "../core/queue-common/src/lag-thresholds.ts";

/**
 * Registry ids and settings ids are PERSISTED: stored rows (the active queue /
 * cache pointer, findability settings, queue lag thresholds) point at them. A
 * change here orphans data, so it needs a forward-only migration, never an
 * edit of this snapshot.
 */
/**
 * Definitions whose `config` was declared but never stored nor read. A secret
 * backend keeps its settings in its own store (Vault: `vault-config-store.ts`).
 */
const NEVER_STORED_CONFIG = new Set(["secrets-backend-local", "secrets-backend-vault"]);

/**
 * Configs whose shape changed on purpose after the baseline was taken, with
 * their version now. Each ships a migration chain that loads what the baseline
 * version stored.
 */
const MIGRATED_SINCE_BASELINE: Record<string, Record<string, number>> = {
  "integration-teams": { teams: 2, post_message: 2 },
  "voice-sip": { sip: 2 },
};

/**
 * A local id and the plugin's own full id (`<pluginId>.<local id>`) are the same
 * stored id; the harness reports the local form.
 */
const localIdOf = ({ pluginId, id }: { pluginId: string; id: string }) =>
  id.startsWith(`${pluginId}.`) ? id.slice(pluginId.length + 1) : id;

describe("registry and settings id stability", () => {
  test("queue and cache plugin ids", () => {
    expect(new InMemoryQueuePlugin().id).toBe("memory");
    expect(new BullMQPlugin(undefined).id).toBe("bullmq");
    expect(new InMemoryCachePlugin().id).toBe("memory");
    expect(new RedisCachePlugin(undefined).id).toBe("redis");
  });

  test("queue and cache plugin config versions are still at v1", () => {
    expect(new InMemoryQueuePlugin().config.version).toBe(1);
    expect(new BullMQPlugin(undefined).config.version).toBe(1);
    expect(new InMemoryCachePlugin().config.version).toBe(1);
    expect(new RedisCachePlugin(undefined).config.version).toBe(1);
  });

  test("settings ids and procedure names", () => {
    expect(findabilitySettings.id).toBe("findability-settings");
    expect(findabilitySettings.names).toEqual({
      get: "getFindabilitySettings",
      update: "setFindabilitySettings",
    });
    expect(queueLagThresholds.id).toBe("queue:lag-thresholds");
  });

  /**
   * Every backend plugin, loaded against a recording environment: the ids it
   * contributes to ANY registry (health-check strategies and collectors,
   * notification and auth strategies, automation actions and triggers,
   * integration providers, telemetry sources, status widgets, dashboard data
   * sources, queue and cache backends, ...) and the config version each carries.
   * The baseline file was generated from the code BEFORE the registration API
   * was unified and must never be regenerated to make a failure pass: a
   * missing id orphans stored rows.
   */
  test("every plugin still registers the same ids at the same config versions", async () => {
    const root = join(import.meta.dir, "..");
    const captured = await captureRegistrations({ root });
    // A plugin whose init throws in the harness registers nothing after the
    // throw, so its ids silently vanish from the comparison. Only these two
    // are known to stop early (the proxy cannot be spread or default-valued);
    // any other failure means the harness lost a plugin and must be fixed.
    expect(Object.keys(captured.initFailures).toSorted()).toEqual([
      "auth",
      "usage-reporting",
    ]);
    if (process.env.REGISTRY_BASELINE_OUT) {
      writeFileSync(
        process.env.REGISTRY_BASELINE_OUT,
        JSON.stringify(
          {
            ids: captured.ids,
            versions: captured.versions,
            namespaces: captured.namespaces,
            builtins: await captureBuiltins(),
          },
          null,
          1,
        ) + "\n",
      );
    }

    // Every registered definition's stored config satisfies the 1.0 bounds
    // contract (described, bounded). The framework enforces the same audit at
    // registration; this reports every offender at once.
    const boundsViolations: string[] = [];
    for (const { pluginId, id, definition } of captured.definitions) {
      const config = (definition as { config?: { schema?: unknown } }).config;
      if (!config?.schema) continue;
      // Status-page widget configs are authored through the page builder and
      // are not part of the 1.0 bounds contract (strategies, collectors,
      // notification and auth strategies, actions, triggers, telemetry sources).
      if ("dtoSchema" in (definition as object)) continue;
      const issues = auditConfigBounds({ schema: config.schema as never });
      for (const issue of issues) {
        boundsViolations.push(`${pluginId}.${id}: ${issue}`);
      }
    }
    expect(boundsViolations).toEqual([]);

    // Registries the platform seeds itself (no plugin contributes them).
    expect(await captureBuiltins()).toEqual(baseline.builtins);

    // An explicit `idNamespace` (status-page widgets keep `statuspage.`) is
    // part of the persisted widget id.
    expect(captured.namespaces).toEqual(baseline.namespaces);

    for (const [pluginId, ids] of Object.entries(baseline.ids)) {
      const current = new Set(captured.ids[pluginId] ?? []);
      const missing = ids.filter(
        (id) => !current.has(localIdOf({ pluginId, id })),
      );
      expect({ pluginId, missing }).toEqual({ pluginId, missing: [] });
    }

    // A registry that gained `Versioned` ships it at version 1; everything
    // that already had a version keeps it.
    const storedVersions: Record<string, Record<string, number>> = baseline.versions;
    const baselineVersions = {
      ...storedVersions,
      ...Object.fromEntries(
        Object.entries(MIGRATED_SINCE_BASELINE).map(([pluginId, versions]) => [
          pluginId,
          { ...storedVersions[pluginId], ...versions },
        ]),
      ),
    };
    for (const [pluginId, byId] of Object.entries(captured.versions)) {
      for (const [id, version] of Object.entries(byId)) {
        const before =
          baselineVersions[pluginId]?.[id] ?? baselineVersions[pluginId]?.[`${pluginId}.${id}`];
        expect({ pluginId, id, version }).toEqual({
          pluginId,
          id,
          version: before ?? 1,
        });
      }
    }
    for (const [pluginId, byId] of Object.entries(baselineVersions)) {
      if (NEVER_STORED_CONFIG.has(pluginId)) continue;
      for (const [id, version] of Object.entries(byId)) {
        expect({ pluginId, id, version: captured.versions[pluginId]?.[localIdOf({ pluginId, id })] }).toEqual({
          pluginId,
          id,
          version,
        });
      }
    }
  });
});
