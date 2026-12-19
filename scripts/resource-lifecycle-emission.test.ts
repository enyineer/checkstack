import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard: every team-scoped resource type announces `created`, `updated` and
 * `deleted` through `emitResourceLifecycle` (the generic `core.resource.*`
 * hooks), so a plugin can react to any owner's resources without knowing the
 * owner.
 *
 * The types are DERIVED, not listed: every `<x>ResourceTypes = { key: ... }`
 * map in a `*-common/src/access.ts`. The owning backend (`*-backend` beside the
 * `*-common`) must contain, in non-test source, one `emitResourceLifecycle(...)`
 * call per event whose arguments name `event: "<event>"` and the type constant
 * `<constName>.<key>`. A write path that forgets the helper is caught by the
 * handler-level tests of each owner; this guard catches a type that never
 * emits at all (or stops emitting one of the three events).
 */
const ROOT = path.join(import.meta.dir, "..");
const EVENTS = ["created", "updated", "deleted"] as const;

interface ResourceTypeDecl {
  commonDir: string;
  constName: string;
  key: string;
}

/** Types the platform declares but no backend writes to; each needs a reason. */
const NO_WRITE_PATH: Record<string, string> = {};

function listDirs(parent: string): string[] {
  const abs = path.join(ROOT, parent);
  if (!fs.existsSync(abs)) return [];
  return fs
    .readdirSync(abs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${parent}/${entry.name}`);
}

function walk({ dir, out }: { dir: string; out: string[] }): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".tsbuild", "dist", "generated"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk({ dir: full, out });
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|it\.test|test-utils)\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

export function declaredResourceTypes(): ResourceTypeDecl[] {
  const decls: ResourceTypeDecl[] = [];
  for (const dir of [...listDirs("core"), ...listDirs("plugins")]) {
    if (!dir.endsWith("-common")) continue;
    const file = path.join(ROOT, dir, "src", "access.ts");
    if (!fs.existsSync(file)) continue;
    const source = fs.readFileSync(file, "utf8");
    const map = /export const (\w+ResourceTypes)\s*=\s*\{([\s\S]*?)\n\};/.exec(source);
    if (!map) continue;
    for (const entry of map[2]!.matchAll(/^\s*(\w+):\s*\w+\.type/gm)) {
      decls.push({ commonDir: dir, constName: map[1]!, key: entry[1]! });
    }
  }
  return decls;
}

/** The text of every `emitResourceLifecycle( ... )` call in `source`. */
export function lifecycleCalls({ source }: { source: string }): string[] {
  const calls: string[] = [];
  let from = 0;
  for (;;) {
    const at = source.indexOf("emitResourceLifecycle(", from);
    if (at === -1) break;
    let depth = 0;
    let end = at + "emitResourceLifecycle".length;
    for (; end < source.length; end++) {
      if (source[end] === "(") depth++;
      else if (source[end] === ")" && --depth === 0) break;
    }
    calls.push(source.slice(at, end + 1));
    from = end + 1;
  }
  return calls;
}

function ownerSource({ commonDir }: { commonDir: string }): string {
  const backend = commonDir.replace(/-common$/, "-backend");
  const abs = path.join(ROOT, backend, "src");
  if (!fs.existsSync(abs)) return "";
  return walk({ dir: abs, out: [] })
    .map((file) => fs.readFileSync(file, "utf8"))
    .join("\n");
}

describe("resource lifecycle emission", () => {
  const decls = declaredResourceTypes();

  it("finds the team-scoped resource types", () => {
    expect(decls.length).toBeGreaterThanOrEqual(20);
  });

  it("recognises a call and its arguments", () => {
    const calls = lifecycleCalls({
      source: `await emitResourceLifecycle({ emitHook, event: "created", resourceType: fooResourceTypes.bar, ids: [f(1)] });`,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('event: "created"');
    expect(calls[0]).toContain("fooResourceTypes.bar");
  });

  for (const decl of decls) {
    const label = `${decl.constName}.${decl.key}`;
    if (label in NO_WRITE_PATH) continue;
    it(`${label} emits created, updated and deleted from its owner`, () => {
      const calls = lifecycleCalls({ source: ownerSource({ commonDir: decl.commonDir }) });
      const missing = EVENTS.filter(
        (event) =>
          !calls.some(
            (call) =>
              call.includes(`event: "${event}"`) && call.includes(label),
          ),
      );
      expect({ type: label, missing }).toEqual({ type: label, missing: [] });
    });
  }
});
