import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard: a bordered, rounded box carries its own background. The run history
 * list had none, so the grid of the detail pages showed through its rows.
 */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

/** Class lists with `border` and `rounded*` but no `bg-*`. */
export function boxesWithoutBackground(source: string): string[] {
  return [...source.matchAll(/"([^"\n]*)"|`([^`]*)`/g)]
    .map((match) => match[1] ?? match[2] ?? "")
    .filter((text) => {
      const classes = text.split(/\s+/);
      return (
        classes.includes("border") &&
        classes.some((name) => name.startsWith("rounded")) &&
        !classes.some((name) => /^(?:[\w-]+:)*bg-/.test(name))
      );
    });
}

describe("bordered boxes in the health check pages", () => {
  it("recognizes a box without a background", () => {
    expect(boxesWithoutBackground(`<div className="h-full rounded-md border" />`)).toHaveLength(1);
    expect(boxesWithoutBackground(`<div className="rounded-md border bg-card" />`)).toEqual([]);
  });

  for (const file of sources(import.meta.dir)) {
    it(file.slice(import.meta.dir.length + 1), () => {
      expect(boxesWithoutBackground(readFileSync(file, "utf8"))).toEqual([]);
    });
  }
});
