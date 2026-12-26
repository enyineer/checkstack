/**
 * Guard (H12): a registry entry, strategy or provider shows its OWN logo, so
 * every contract/definition `icon` field must accept a `PluginIcon`
 * (`IconName | { svg } | { url }`, validated with `pluginIconSchema`), never
 * only the closed lucide / built-in brand name set or a bare `z.string()`.
 *
 * Deliberately closed and therefore allow-listed: icons of the app shell's own
 * information architecture (route `ia` placements, settings pages and groups,
 * level-1 nodes in `@checkstack/common`), the frontend plugin registry's
 * resolved nav entry, and the resource-resolver's per-resource glyph. Those are
 * a closed platform concern drawn from the shell's lucide set; a plugin cannot
 * add a level-1 node, so nothing a third party ships goes through them. Plain
 * `icon: "Name"` literals (a value, not a type) are never flagged. A single
 * field that is intentionally a closed glyph (a resolved resource's lucide icon)
 * carries a `// closed-icon: <reason>` comment on the line above.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");

/** Files whose `icon` is a closed shell concern (see the header). */
const CLOSED_SHELL_ICONS = new Set([
  "core/common/src/ia.ts",
  "core/common/src/settings.ts",
  "core/frontend-api/src/plugin-registry.ts",
  "core/backend-api/src/resource-resolver.ts",
  "core/automation-frontend/src/editor/condition-kind.ts",
  "core/automation-frontend/src/editor/add-dialog.logic.ts",
  "core/automation-frontend/src/editor/action-helpers.ts",
]);

const CLOSED_TYPE =
  /\bicon\??:\s*(?:Readonly<)?(?:LucideIconName|IconName)\b|\bicon\??:\s*(?:lucideIconSchema)\b|\bicon\??:\s*z\.string\(\)/;

async function violations(): Promise<string[]> {
  const found: string[] = [];
  const glob = new Glob(
    "{core,plugins}/*-{common,backend-api}/src/**/*.{ts,tsx}",
  );
  for await (const file of glob.scan({ cwd: ROOT })) {
    if (file.includes(".test.") || file.includes("node_modules")) continue;
    if (CLOSED_SHELL_ICONS.has(file)) continue;
    const lines = (await Bun.file(resolve(ROOT, file)).text()).split("\n");
    lines.forEach((line, index) => {
      if (line.trimStart().startsWith("*") || line.trimStart().startsWith("//"))
        return;
      if (lines[index - 1]?.includes("closed-icon:")) return;
      if (CLOSED_TYPE.test(line))
        found.push(
          `${relative(ROOT, resolve(ROOT, file))}:${index + 1}: ${line.trim()}`,
        );
    });
  }
  return found.toSorted();
}

describe("plugin icons stay open", () => {
  it("no contract or definition `icon` is typed with a closed icon type", async () => {
    expect(await violations()).toEqual([]);
  });
});
