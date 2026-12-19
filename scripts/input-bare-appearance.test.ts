/**
 * Guard: a borderless `<Input>` uses `appearance="bare"`, never a hand-made
 * `border-0` / `ring-0` override in `className`. The shared focus ring keeps
 * `ring-offset-2`; zeroing only the ring width still paints a 2px frame in the
 * ring colour (the command palette's search field showed exactly that).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const OVERRIDE = /<Input\b[^>]*?className=(?:"[^"]*|\{[^}]*)\b(?:border-0|border-none|ring-0)\b/s;

describe("borderless inputs use appearance=bare", () => {
  it("finds no Input that overrides its border or ring in className", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT }),
    ].filter(
      (file) =>
        !file.endsWith(".test.tsx") &&
        OVERRIDE.test(readFileSync(path.join(ROOT, file), "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern", () => {
    expect(OVERRIDE.test('<Input value={q} className="border-0 bg-transparent" />')).toBe(true);
    expect(OVERRIDE.test('<Input\n  value={q}\n  className="px-0 focus-visible:ring-0"\n/>')).toBe(true);
    expect(OVERRIDE.test('<Input appearance="bare" className="text-base" />')).toBe(false);
  });
});
