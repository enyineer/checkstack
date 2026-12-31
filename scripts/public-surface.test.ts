import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  analyzePublicSurface,
  findUnneededNames,
  namesImportedByText,
  namesUsedBy,
} from "./public-surface.logic";

/**
 * Guard: every public name of a plugin-facing package is one a plugin author
 * needs.
 *
 * A public name is a promise for the whole of 1.x. So a name is public only if
 * a plugin uses it (tests count), a guide, a scaffold template or a UI story
 * shows it, or the declaration of such a name mentions it. For a name an author
 * needs that nothing here uses yet, say why on the declaration:
 *
 *   @public Lets a strategy tell a timeout from a refused connection.
 *
 * (as a JSDoc tag). Everything else is either
 *
 * - used by the host only: move it to the package's `./host` entry, or
 * - used by nobody outside its package: take it out of the index.
 */
const ROOT = path.join(import.meta.dir, "..");

const temporary = mkdtempSync(path.join(tmpdir(), "public-surface-"));
afterAll(() => rmSync(temporary, { recursive: true, force: true }));

/** The names of `source` that are reported when a plugin uses `used`. */
function unneededIn({ source, used }: { source: string; used: readonly string[] }): string[] {
  const dir = mkdtempSync(path.join(temporary, "case-"));
  mkdirSync(path.join(dir, "src"));
  const file = path.join(dir, "src/index.ts");
  writeFileSync(file, source);
  return findUnneededNames({
    root: dir,
    entries: [{ specifier: "@checkstack/x", file }],
    isNeeded: ({ name }) => used.includes(name),
  }).map(({ name }) => name);
}

describe("reading who uses a name", () => {
  const uses = (source: string): string[] =>
    namesUsedBy({ file: "a.tsx", source }).map(({ specifier, name }) => `${specifier}#${name}`);

  it("sees named imports, renames and re-exports", () => {
    expect(
      uses(`
        import { a, b as c, type D } from "@checkstack/x";
        export { e } from "@checkstack/x/sub";
      `),
    ).toEqual(["@checkstack/x#a", "@checkstack/x#b", "@checkstack/x#D", "@checkstack/x/sub#e"]);
  });

  it("sees the members taken from a namespace import", () => {
    expect(
      uses(`
        import * as x from "@checkstack/x";
        const { b } = x;
        type T = x.C;
        x.a();
      `).toSorted(),
    ).toEqual(["@checkstack/x#C", "@checkstack/x#a", "@checkstack/x#b"]);
  });

  it("sees dynamic imports and import types", () => {
    expect(
      uses(`
        const { a } = await import("@checkstack/x");
        const L = lazy(() => import("@checkstack/x").then((m) => ({ default: m.B })));
        type T = import("@checkstack/x").C;
      `).toSorted(),
    ).toEqual(["@checkstack/x#B", "@checkstack/x#C", "@checkstack/x#a"]);
  });

  it("reads the imports of a code block, past its comments", () => {
    expect(
      namesImportedByText({
        text: 'import {\n  a, // { not, these }\n  type B,\n} from "@checkstack/x";',
      }).map(({ name }) => name),
    ).toEqual(["a", "B"]);
  });
});

describe("finding the names no plugin needs", () => {
  it("reports a name nothing uses and keeps the used one", () => {
    expect(
      unneededIn({ source: "export const used = 1;\nexport const hostOnly = 2;", used: ["used"] }),
    ).toEqual(["hostOnly"]);
  });

  it("keeps what the declaration of a used name mentions", () => {
    expect(
      unneededIn({
        source: `
          export interface Options { mode: Mode }
          export type Mode = "a" | "b";
          export function used(options: Options): void { void hidden; void options; }
          export const hidden = 1;
        `,
        used: ["used"],
      }),
    ).toEqual(["hidden"]);
  });

  it("keeps a name with a stated reason, and only with one", () => {
    expect(
      unneededIn({
        source: `
          /** @public Lets a plugin recognize a timeout. */
          export const reasoned = 1;
          /** @public */
          export const bare = 2;
        `,
        used: [],
      }),
    ).toEqual(["bare"]);
  });
});

describe("the public API of the plugin-facing packages", () => {
  let surface: ReturnType<typeof analyzePublicSurface> | undefined;
  const analyzed = (): ReturnType<typeof analyzePublicSurface> =>
    (surface ??= analyzePublicSurface({ root: ROOT }));

  it("offers only names a plugin author needs", () => {
    const { entries, consumersOf, unneeded } = analyzed();
    expect(entries.length).toBeGreaterThan(60);
    expect(
      unneeded.map(({ specifier, name, file, line }) => {
        const consumers = consumersOf({ specifier, name });
        return `${file}:${line} ${specifier} ${name}: ${
          consumers.length > 0
            ? `used only by the host (${consumers.join(", ")}), move it to ./host`
            : "used by nobody, take it out of the index"
        }`;
      }),
    ).toEqual([]);
  }, 180_000);

  it("offers no function that withdraws or resets what plugins registered", () => {
    const offenders = analyzed()
      .publicValues.filter(
        ({ specifier, name }) =>
          // The test tools clean up after a test and are part of no real plugin.
          !/\/test-utils-|\/testing$/.test(specifier) &&
          /^(?:unregister|deregister|reset|clearAll|removeAll)[A-Z]/.test(name),
      )
      .map(({ specifier, name }) => `${specifier} ${name}`);
    expect(offenders).toEqual([]);
  }, 180_000);
});
