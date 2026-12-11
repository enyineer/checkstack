/**
 * Guard: a `text-status-<kind>-foreground` class is the text colour FOR a
 * `bg-status-<kind>` fill. Used alone it lands on a card surface, where the
 * dark theme's foreground (near-black) is invisible: the result viewer drew
 * every number (status code, response time, body size) unreadable this way.
 * Plain text on a surface uses `text-status-<kind>-text` or `text-foreground`.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const STRING_LITERAL = /["'`]([^"'`]*)["'`]/g;
const FOREGROUND = /(?<![\w-])text-status-([a-z]+)-foreground(?![\w-])/;

/** Class strings in `source` that use a status foreground without its fill. */
function unpairedStatusForegrounds({ source }: { source: string }): string[] {
  const offenders: string[] = [];
  for (const line of source.split("\n")) {
    for (const match of line.matchAll(STRING_LITERAL)) {
      const classes = match[1] ?? "";
      const kind = FOREGROUND.exec(classes)?.[1];
      if (kind && !line.includes(`bg-status-${kind}`)) offenders.push(classes.trim());
    }
  }
  return offenders;
}

describe("status foreground colours are paired with their fill", () => {
  it("finds no text-status-*-foreground without bg-status-* on the same line", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/{src,stories}/**/*.tsx").scanSync({ cwd: ROOT }),
    ].flatMap((file) =>
      unpairedStatusForegrounds({ source: readFileSync(path.join(ROOT, file), "utf8") }).map(
        (classes) => `${file}: ${classes}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern", () => {
    expect(unpairedStatusForegrounds({ source: 'number: "text-status-info-foreground",' })).toEqual([
      "text-status-info-foreground",
    ]);
    expect(
      unpairedStatusForegrounds({ source: 'className="bg-status-down text-status-down-foreground"' }),
    ).toEqual([]);
    expect(unpairedStatusForegrounds({ source: 'className="text-status-down-text"' })).toEqual([]);
  });
});
