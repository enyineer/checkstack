import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard for the `contributes` ordering trap (extensibility audit F35).
 *
 * An extension point created with `initBeforeConsumersOf` (the queue and cache
 * backends) only works when its contributor declares
 * `registerInit({ contributes: [thatPoint] })`: the host orders the contributor
 * before every consumer of the named services from that list alone. A
 * contributor that calls `env.getExtensionPoint(thatPoint)` without it is
 * initialized in an arbitrary order, so the manager can start without its
 * backend. The host refuses the contribution at boot (`assertOrderingDeclared`);
 * this guard catches the same mistake statically, for plugins no test boots.
 */
const ROOT = path.join(import.meta.dir, "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".tsbuild" ||
      entry.name === "generated"
    )
      continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

const files = ["core", "plugins"].flatMap((top) =>
  fs
    .readdirSync(path.join(ROOT, top))
    .map((name) => path.join(ROOT, top, name, "src"))
    .filter((src) => fs.existsSync(src))
    .flatMap((src) => sourceFiles(src)),
);
const texts = files.map((file) => ({
  file,
  text: fs.readFileSync(file, "utf8"),
}));

/** Exported names of every extension point that declares `initBeforeConsumersOf`. */
function orderedPoints(): string[] {
  const names: string[] = [];
  for (const { text } of texts) {
    for (const match of text.matchAll(
      /export const (\w+)\s*=\s*createExtensionPoint<[^>]*>\(\{(?:(?!\}\);)[\s\S])*?\binitBeforeConsumersOf\b/g,
    )) {
      names.push(match[1] ?? "");
    }
  }
  return names;
}

describe("extension points that need init ordering", () => {
  const points = orderedPoints();

  it("finds the queue and cache backend points (the scan is not empty)", () => {
    expect(points).toContain("queueBackendExtensionPoint");
    expect(points).toContain("cacheBackendExtensionPoint");
  });

  it("every contributor declares them in registerInit({ contributes })", () => {
    const offenders: string[] = [];
    for (const point of points) {
      const contributes = new RegExp(
        `contributes:\\s*\\[[^\\]]*\\b${point}\\b`,
      );
      for (const { file, text } of texts) {
        if (!new RegExp(`getExtensionPoint\\(\\s*${point}\\s*\\)`).test(text))
          continue;
        if (!contributes.test(text))
          offenders.push(`${path.relative(ROOT, file)} -> ${point}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
