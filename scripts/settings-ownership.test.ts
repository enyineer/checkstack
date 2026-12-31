import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Glob } from "bun";

/**
 * A setting belongs to ONE plugin, and only that plugin's backend and frontend
 * use its `defineSettings` definition. A setting several plugins need (the
 * outbound proxy used by the update check AND usage reporting) is owned by a
 * plugin of its own, listed in SHARED_SETTING_OWNERS, never by one of its
 * consumers: putting the proxy in the update check plugin made usage reporting
 * read "Updates" settings and hid the proxy under the wrong page.
 *
 * SHARED_SETTING_OWNERS names the plugins that exist to own a cross-cutting
 * setting. It describes the architecture; it is not a list of exceptions.
 */
const ROOT = path.resolve(import.meta.dir, "..");

export const SHARED_SETTING_OWNERS: ReadonlySet<string> = new Set(["outbound-proxy"]);

const DEFINE_SETTINGS_EXPORT = /export\s+const\s+(\w+)\s*=\s*defineSettings\s*[<(]/g;
const IMPORT_FROM_COMMON =
  /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"@checkstack\/([\w-]+)-common"/g;

/** `pluginId -> names of its exported settings definitions`, from `*-common` sources. */
export function collectSettingsDefinitions({
  files,
}: {
  files: ReadonlyArray<{ pluginId: string; source: string }>;
}): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>();
  for (const { pluginId, source } of files) {
    for (const match of source.matchAll(DEFINE_SETTINGS_EXPORT)) {
      const names = owners.get(pluginId) ?? new Set<string>();
      names.add(match[1]!);
      owners.set(pluginId, names);
    }
  }
  return owners;
}

/** Foreign settings definitions a plugin source imports, as `owner:name`. */
export function findForeignSettingsImports({
  pluginId,
  source,
  definitions,
  sharedOwners = SHARED_SETTING_OWNERS,
}: {
  pluginId: string;
  source: string;
  definitions: Map<string, Set<string>>;
  sharedOwners?: ReadonlySet<string>;
}): string[] {
  const hits: string[] = [];
  for (const match of source.matchAll(IMPORT_FROM_COMMON)) {
    const owner = match[2]!;
    if (owner === pluginId || sharedOwners.has(owner)) continue;
    const defs = definitions.get(owner);
    if (!defs) continue;
    for (const raw of match[1]!.split(",")) {
      const name = raw.replace(/^\s*type\s+/, "").split(/\s+as\s+/)[0]!.trim();
      if (defs.has(name)) hits.push(`${owner}:${name}`);
    }
  }
  return hits;
}

/** `core/foo-backend/src/x.ts` -> `foo`. */
function pluginIdOf(file: string): string | undefined {
  return /^(?:core|plugins)\/([\w-]+?)-(?:common|backend|frontend)\//.exec(file)?.[1];
}

describe("settings belong to one plugin", () => {
  it("flags a plugin using another plugin's settings definition", () => {
    const definitions = collectSettingsDefinitions({
      files: [{ pluginId: "updates", source: "export const proxySettings = defineSettings({" }],
    });
    const source = 'import { proxySettings, other } from "@checkstack/updates-common";';
    expect(findForeignSettingsImports({ pluginId: "usage-reporting", source, definitions })).toEqual([
      "updates:proxySettings",
    ]);
    // The owner itself, and a shared-setting owner, are fine.
    expect(findForeignSettingsImports({ pluginId: "updates", source, definitions })).toEqual([]);
    expect(
      findForeignSettingsImports({
        pluginId: "usage-reporting",
        source,
        definitions,
        sharedOwners: new Set(["updates"]),
      }),
    ).toEqual([]);
  });

  it("no plugin uses a settings definition another plugin owns", () => {
    const sources = [...new Glob("{core,plugins}/*-{common,backend,frontend}/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT })]
      .filter((file) => !/node_modules|\.test\.tsx?$/.test(file))
      .flatMap((file) => {
        const pluginId = pluginIdOf(file);
        return pluginId ? [{ file, pluginId, source: readFileSync(path.join(ROOT, file), "utf8") }] : [];
      });
    const definitions = collectSettingsDefinitions({
      files: sources.filter(({ file }) => /-common\//.test(file)),
    });
    expect(definitions.size).toBeGreaterThan(3);
    const offenders = sources.flatMap(({ file, pluginId, source }) =>
      findForeignSettingsImports({ pluginId, source, definitions }).map((hit) => `${file}: ${hit}`),
    );
    expect(offenders).toEqual([]);
  });
});
