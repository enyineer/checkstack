import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard: plugin install sources are an OPEN, registry-driven set.
 *
 * The install UI lists whatever `pluginInstallerRegistry` has registered, and a
 * `PluginSource` carries an open `type` string. A closed zod union or a
 * hard-coded tab list in the contract or the form brings back the "a new
 * source needs a core edit" bug (and the dead `catalog` source).
 */
const ROOT = path.join(import.meta.dir, "..");
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

describe("plugin install sources are open", () => {
  it("the common PluginSource is not a closed discriminated union", () => {
    const source = read("core/common/src/plugin-source.ts");
    expect(source).not.toMatch(/discriminatedUnion/);
    expect(source).not.toMatch(/z\.literal\("catalog"\)/);
  });

  it("the install form takes its tabs from the registry, not a literal list", () => {
    const form = read(
      "core/pluginmanager-frontend/src/components/SourceForm.tsx",
    );
    expect(form).toContain("listInstallSources");
    expect(form).not.toMatch(/["']catalog["']/);
    expect(form).not.toMatch(/id:\s*["'](npm|tarball|github)["']/);
  });

  it("the backend registry has no per-type Record keyed by a closed union", () => {
    const registry = read(
      "core/backend/src/services/plugin-installers/installer-registry.ts",
    );
    expect(registry).not.toMatch(/Record<PluginSource\["type"\]/);
    expect(registry).not.toMatch(/catalog/i);
  });
});
