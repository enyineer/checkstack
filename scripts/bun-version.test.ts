import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const read = (file: string): string => readFileSync(path.join(ROOT, file), "utf8");
const tracked = (...patterns: string[]): string[] =>
  Bun.spawnSync(["git", "ls-files", "--", ...patterns], { cwd: ROOT })
    .stdout.toString()
    .split("\n")
    .filter(Boolean);

/**
 * CI and local tools follow `packageManager`. The release images must run that
 * exact version too: a floating `oven/bun:1-alpine` picks up a new Bun on its
 * own, so an image ships on a runtime no test ever ran on.
 */
const version = /"packageManager": "bun@([\d.]+)"/.exec(read("package.json"))?.[1] ?? "";

describe("one Bun version everywhere", () => {
  test("the root package.json names it", () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test("every image is built on it", () => {
    const wrong: string[] = [];
    let seen = 0;
    for (const file of tracked("*Dockerfile*", "scripts/*.ts", "scripts/**/*.ts", "*compose*.yml")) {
      if (file === "scripts/bun-version.test.ts") continue;
      for (const [, tag] of read(file).matchAll(/oven\/bun:([\w.-]+)/g)) {
        seen += 1;
        if (tag !== version && !tag?.startsWith(`${version}-`)) wrong.push(`${file}: oven/bun:${tag}`);
      }
    }
    expect(seen).toBeGreaterThan(8);
    expect(wrong).toEqual([]);
  });

  test("Renovate and the Bun types follow it", () => {
    expect(read("renovate.json")).toContain(`"bun": "${version}"`);
    const wrong = tracked("package.json", "*/package.json").filter((file) => {
      const range = /"@types\/bun": "([^"]+)"/.exec(read(file))?.[1];
      return range !== undefined && range !== `^${version}`;
    });
    expect(wrong).toEqual([]);
  });
});
