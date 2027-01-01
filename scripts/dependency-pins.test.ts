import { describe, expect, it } from "bun:test";
import path from "node:path";
import { resolvePlaywrightVersion } from "./install-playwright";

const ROOT = path.join(import.meta.dir, "..");

interface Use {
  file: string;
  range: string;
}

/** Every external dependency of the workspace packages with the ranges asked for. */
async function usesByDependency(): Promise<Map<string, Use[]>> {
  const uses = new Map<string, Use[]>();
  const files = [
    ...new Bun.Glob("{core,plugins}/*/package.json").scanSync({ cwd: ROOT }),
  ].toSorted();
  for (const file of files) {
    const manifest = (await Bun.file(path.join(ROOT, file)).json()) as Record<
      "dependencies" | "devDependencies",
      Record<string, string> | undefined
    >;
    for (const ranges of [manifest.dependencies, manifest.devDependencies]) {
      for (const [name, range] of Object.entries(ranges ?? {})) {
        if (range.startsWith("workspace:")) continue;
        uses.set(name, [...(uses.get(name) ?? []), { file, range }]);
      }
    }
  }
  return uses;
}

/** Pinned on purpose, and held to one version by an override in package.json. */
const PINNED_WITH_OVERRIDE = new Set(["lucide-react"]);

describe("dependency ranges of the workspace", () => {
  it("pins no version exactly that other packages take a range of", async () => {
    // The lockfile decides the version. One exact pin next to ranges installs a
    // second copy as soon as the lockfile moves on, and libraries that take it
    // as a peer (drizzle-orm takes pg) exist twice, with types that do not match.
    const pins = [...(await usesByDependency())].flatMap(([name, uses]) =>
      !PINNED_WITH_OVERRIDE.has(name) && uses.some(({ range }) => !/^\d/.test(range))
        ? uses
            .filter(({ range }) => /^\d/.test(range))
            .map(({ file, range }) => `${file}: ${name} ${range}`)
        : [],
    );
    expect(pins).toEqual([]);
  });

  it("installs one Playwright, so the tests and the browser check share its browser", async () => {
    // `playwright` and `@playwright/test` are one release under two names.
    const lockfileText = await Bun.file(path.join(ROOT, "bun.lock")).text();
    expect(resolvePlaywrightVersion({ lockfileText })).toMatch(/^\d/);
  });

  it("holds the packages pinned on purpose to that one version", async () => {
    const { overrides } = (await Bun.file(path.join(ROOT, "package.json")).json()) as {
      overrides: Record<string, string>;
    };
    const uses = await usesByDependency();
    for (const name of PINNED_WITH_OVERRIDE) {
      const pins = (uses.get(name) ?? []).filter(({ range }) => /^\d/.test(range));
      expect(pins.length).toBeGreaterThan(0);
      for (const { range } of pins) expect(overrides[name]).toBe(range);
    }
  });
});
