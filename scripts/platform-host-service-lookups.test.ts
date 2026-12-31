import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard: the platform reads its own HOST services as `core`.
 *
 * A runtime-installed plugin is denied host-scope services
 * (`ServiceRegistry.denyHostServices`). When the plugin loader fetched the
 * resource resolver registry with the loading plugin's id, to publish that
 * plugin's resources on its behalf, every runtime install failed with "Service
 * 'core.resourceResolverRegistry' is a host service and is not available to the
 * runtime-installed plugin". Build-time plugins are never denied, so unit tests
 * and the E2E suite stayed green; only the external-plugin install test caught it.
 *
 * Platform code in core/backend that calls `registry.get(hostServices.X, ...)`
 * must therefore pass `{ pluginId: "core" }`.
 */
const ROOT = path.join(import.meta.dir, "..");
const BACKEND_SRC = path.join(ROOT, "core/backend/src");

export function findPluginScopedHostLookups({
  source,
}: {
  source: string;
}): string[] {
  const hits: string[] = [];
  const lookup =
    /registry\.get\(\s*hostServices\.(\w+)\s*,\s*\{([^}]*)\}\s*,?\s*\)/g;
  for (const match of source.matchAll(lookup)) {
    const metadata = match[2]!.replaceAll(/\s+/g, " ").trim();
    if (!/^pluginId:\s*"core",?$/.test(metadata)) {
      hits.push(`${match[1]}: { ${metadata} }`);
    }
  }
  return hits;
}

describe("platform host-service lookups", () => {
  it("flags a host service read as the loading plugin", () => {
    expect(
      findPluginScopedHostLookups({
        source: `deps.registry.get(hostServices.resourceResolverRegistry, { pluginId })`,
      }),
    ).toEqual(["resourceResolverRegistry: { pluginId }"]);
    expect(
      findPluginScopedHostLookups({
        source: `this.registry.get(hostServices.eventBus, {\n  pluginId: "core",\n})`,
      }),
    ).toEqual([]);
  });

  it("core/backend reads every host service as core", () => {
    const offenders: string[] = [];
    for (const file of new Glob("**/*.ts").scanSync({ cwd: BACKEND_SRC })) {
      if (file.includes(".test.")) continue;
      const source = readFileSync(path.join(BACKEND_SRC, file), "utf8");
      for (const hit of findPluginScopedHostLookups({ source })) {
        offenders.push(`core/backend/src/${file}: ${hit}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
