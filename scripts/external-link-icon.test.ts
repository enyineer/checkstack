import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: the "opens elsewhere" icon (`ExternalLink`) only stands on a link that
 * opens a new tab (`target="_blank"`). On a link inside the app it announces a
 * new window that never comes; such a link takes a chevron.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.tsx", "plugins/*/src/**/*.tsx"];

/** Line numbers of `ExternalLink` icons whose nearest link does not open a new tab. */
export function findInAppExternalIcons({ source }: { source: string }): number[] {
  return [...source.matchAll(/<ExternalLink\b/g)].flatMap((icon) => {
    const before = source.slice(0, icon.index);
    const link = [...before.matchAll(/<(?:a|Link|NavLink|\w+Action|\w+Button)\s/g)].at(-1);
    const opened = link === undefined ? "" : before.slice(link.index);
    // An icon standing right before its link counts as on it.
    const after = source.slice(icon.index, icon.index + 300);
    return /target="_blank"/.test(opened + after) ? [] : [before.split("\n").length];
  });
}

describe("findInAppExternalIcons", () => {
  test("flags the icon in a link inside the app", () => {
    expect(findInAppExternalIcons({ source: `<Link to="/runs">All runs <ExternalLink /></Link>` })).toEqual([1]);
  });
  test("accepts it in a link that opens a new tab", () => {
    expect(
      findInAppExternalIcons({ source: `<a href={docs} target="_blank" rel="noreferrer">Docs <ExternalLink /></a>` }),
    ).toEqual([]);
  });
});

describe("links inside the app", () => {
  test("never carry the external link icon", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
        for (const line of findInAppExternalIcons({ source: readFileSync(join(ROOT, file), "utf8") })) {
          offenders.push(`${file}:${line}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
