/**
 * Guard (UX critic M6): every keyboard chord opens exactly one thing.
 * "Manage announcements" and "Manage automations" both claimed Shift+Cmd+A.
 *
 * Collects the command-palette `shortcuts: [...]` of every backend and the
 * frontend `shortcut: "..."` declarations (right panels), normalizes the
 * modifier spelling (`mod` = `meta` on a Mac and `ctrl` elsewhere) and fails on
 * any chord claimed twice.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (/\.tsx?$/.test(entry) && !entry.includes(".test.")) out.push(full);
  }
  return out;
}

const files = ["core", "plugins"].flatMap((root) =>
  readdirSync(path.join(ROOT, root))
    .map((name) => path.join(ROOT, root, name, "src"))
    .filter((dir) => {
      try {
        return statSync(dir).isDirectory();
      } catch {
        return false;
      }
    })
    .flatMap((dir) => listSources(dir)),
);

/** `mod+j` -> [`meta+j`, `ctrl+j`]; modifiers sorted so spelling order does not matter. */
function normalizeChord({ chord }: { chord: string }): string[] {
  const parts = chord
    .toLowerCase()
    .split("+")
    .map((part) => part.trim());
  const key = parts.pop() ?? "";
  const expand = (mods: string[]) => [...mods].toSorted().concat(key).join("+");
  if (parts.includes("mod")) {
    const rest = parts.filter((part) => part !== "mod");
    return [expand([...rest, "meta"]), expand([...rest, "ctrl"])];
  }
  return [expand(parts)];
}

/** One entry per declaration (a command's chord list, or one panel chord). */
function collectChords({ source }: { source: string }): string[][] {
  const groups: string[][] = [];
  for (const match of source.matchAll(/\bshortcuts:\s*\[([^\]]*)\]/g)) {
    const chords = [...match[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
    if (chords.length > 0) groups.push(chords);
  }
  for (const match of source.matchAll(/\bshortcut:\s*["']([^"']+)["']/g)) {
    groups.push([match[1]]);
  }
  return groups;
}

describe("keyboard shortcuts are unique", () => {
  it("normalizes mod and modifier order", () => {
    expect(normalizeChord({ chord: "mod+j" })).toEqual(["meta+j", "ctrl+j"]);
    expect(normalizeChord({ chord: "shift+meta+A" })).toEqual(["meta+shift+a"]);
  });

  it("no chord is claimed by two commands or panels", () => {
    const owners = new Map<string, string[]>();
    for (const file of files) {
      const rel = path.relative(ROOT, file);
      for (const [index, group] of collectChords({
        // Drop block comments: doc examples are not declarations.
        source: readFileSync(file, "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, ""),
      }).entries()) {
        const owner = `${rel}#${index}`;
        for (const chord of new Set(group.flatMap((c) => normalizeChord({ chord: c })))) {
          owners.set(chord, [...(owners.get(chord) ?? []), owner]);
        }
      }
    }
    expect(owners.size).toBeGreaterThan(5);
    const clashes = [...owners].filter(([, list]) => list.length > 1);
    expect(clashes).toEqual([]);
  });
});
