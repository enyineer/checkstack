import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Guard: ONE plugin resolves each problem-story link namespace.
 *
 * `defineStoryLinkResolver({ namespace })` answers the links a kind's story
 * names in that namespace ("catalog", "metricstream", ...). Two resolvers for
 * one namespace would race: whichever the registry reads first wins, and a link
 * the other would have hidden (the viewer may not read it) could be shown. The
 * display-name registry already throws on a duplicate namespace at
 * registration; this is the static equivalent for story links.
 */

const ROOT = join(import.meta.dir, "..");

function sources({ dir }: { dir: string }): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "generated" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources({ dir: path }));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

const files = ["core", "plugins"].flatMap((top) =>
  readdirSync(join(ROOT, top)).flatMap((pkg) => {
    const src = join(ROOT, top, pkg, "src");
    try {
      return sources({ dir: src });
    } catch {
      return [];
    }
  }),
);

const constants = new Map<string, string>();
for (const file of files) {
  for (const match of readFileSync(file, "utf8").matchAll(/export const (\w+) = "([^"]+)";/g)) {
    constants.set(match[1]!, match[2]!);
  }
}

interface Resolver {
  namespace: string;
  file: string;
}

function resolvers(): Resolver[] {
  const found: Resolver[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const call of text.matchAll(/defineStoryLinkResolver\(\{([\s\S]*?\bnamespace:\s*[^,\s]+)/g)) {
      const ns = /namespace:\s*(?:"([^"]+)"|(\w+))/.exec(call[1]!);
      if (!ns) continue;
      const namespace = ns[1] ?? constants.get(ns[2]!);
      found.push({ namespace: namespace ?? `unresolved:${ns[2]}`, file: relative(ROOT, file) });
    }
  }
  // The generic definition itself is not a resolver.
  return found.filter((r) => !r.file.endsWith("problems-common/src/slots.ts"));
}

describe("problem-story link namespaces", () => {
  const all = resolvers();

  test("every in-tree resolver's namespace can be read", () => {
    expect(all.length).toBeGreaterThan(10);
    expect(all.filter((r) => r.namespace.startsWith("unresolved:"))).toEqual([]);
  });

  test("each namespace is resolved by exactly one plugin", () => {
    const byNamespace = new Map<string, string[]>();
    for (const r of all) byNamespace.set(r.namespace, [...(byNamespace.get(r.namespace) ?? []), r.file]);
    const duplicated = [...byNamespace].filter(([, list]) => list.length > 1);
    expect(duplicated).toEqual([]);
  });
});
