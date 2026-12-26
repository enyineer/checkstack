import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard (GH-42): a `SettingsSection` is already the card. A component that
 * stands directly in one draws no second box: no `Card` around its content and
 * no table with its own surface (`<DataTable surface={false}>`).
 */
const ROOT = path.resolve(import.meta.dir, "..");
const read = (file: string) => readFileSync(file, "utf8");

/** Components that stand directly in a section of this file, with their import. */
function childrenOfSections(source: string): Array<{ name: string; from: string }> {
  const names = [
    ...source.matchAll(/<SettingsSection\b(?:[^>]|=>)*?[^=/]>\s*<([A-Z]\w*)/g),
  ].map(([, name = ""]) => name);
  return [...new Set(names)].flatMap((name) => {
    const from = new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from "(\\.[^"]+)"`).exec(source)?.[1];
    return from ? [{ name, from }] : [];
  });
}

const FRONTENDS = ["core/*-frontend/src/**/*.tsx", "plugins/*-frontend/src/**/*.tsx"];

function sourceFiles(): string[] {
  return FRONTENDS.flatMap((pattern) => [
    ...new Glob(pattern).scanSync({ cwd: ROOT, absolute: true }),
  ]).filter((file) => !/\.(?:test|stories)\.tsx$/.test(file));
}

/** The file and every file of its own package that it draws with. */
function reachableFrom(roots: readonly string[]): string[] {
  const seen = new Set<string>();
  const queue = [...roots];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, from = ""] of read(file).matchAll(/from "(\.[^"]+)"/g)) {
      const target = path.resolve(path.dirname(file), from);
      const found = [target, `${target}.tsx`, `${target}.ts`].find(
        (candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate),
      );
      if (found) queue.push(found);
    }
  }
  return [...seen];
}

/** What gives a settings page a look of its own: another card, another width. */
function ownFrame(source: string): string[] {
  return [
    ...(/<Card\b/.test(source) ? ["Card"] : []),
    ...(/<SectionCard\b/.test(source) ? ["SectionCard"] : []),
    ...[...source.matchAll(/\bmax-w-(?:[3-7]xl|screen-\w+)\b/g)].map(([width]) => width),
  ];
}

/** Pages below a settings page (`subRouteLoads`), by the file that draws them. */
function subPages(file: string): string[] {
  const loads = /subRouteLoads: \{[\s\S]*?\n\s*\},/g;
  return [...read(file).matchAll(loads)].flatMap(([block]) =>
    [...block.matchAll(/import\("(\.[^"]+)"\)/g)].map(
      ([, from = ""]) => `${path.resolve(path.dirname(file), from)}.tsx`,
    ),
  );
}

/** `PageLayout`s that leave the full width a settings sub page has. */
function narrowLayouts(source: string): number {
  return [...source.matchAll(/<PageLayout\b((?:[^>]|=>)*)>/g)].filter(
    ([, attributes = ""]) => !attributes.includes('maxWidth="full"'),
  ).length;
}

/** The second box a component draws, if any: a Card anywhere, or a table with its own surface. */
function ownBox(source: string): string | undefined {
  if (/<Card\b/.test(source)) return "Card";
  const table = /\breturn \(?\s*<DataTable\b(?:(?!\/>)[\s\S])*/.exec(source)?.[0];
  return table !== undefined && !/\bsurface=\{false\}/.test(table) ? "DataTable" : undefined;
}

describe("a settings section holds no second card", () => {
  test("the guard sees both boxes", () => {
    expect(
      childrenOfSections('import { A } from "./A";\n<SettingsSection id="a" title="A"><A /></SettingsSection>'),
    ).toEqual([{ name: "A", from: "./A" }]);
    expect(ownBox("return (\n <Card><p/></Card>)")).toBe("Card");
    expect(ownBox("return <DataTable data={a} />;")).toBe("DataTable");
    expect(ownBox("return <DataTable surface={false} data={a} />;")).toBeUndefined();
  });

  test("no component in a section draws one", () => {
    const offenders = sourceFiles()
      .flatMap((file) =>
        childrenOfSections(read(file)).flatMap(({ name, from }) => {
          const target = `${path.resolve(path.dirname(file), from)}.tsx`;
          const box = existsSync(target) ? ownBox(read(target)) : undefined;
          return box ? [`${path.relative(ROOT, target)}: ${box} (in ${name})`] : [];
        }),
      );
    expect(offenders).toEqual([]);
  });
});

describe("every settings page has one of two widths and one card style (GH-42)", () => {
  test("the guard sees an own card and an own width", () => {
    expect(ownFrame('<Card className="max-w-3xl">')).toEqual(["Card", "max-w-3xl"]);
    expect(ownFrame('<SettingsSection id="a"><p className="max-w-prose" /></SettingsSection>')).toEqual([]);
    expect(narrowLayouts('<PageLayout title="A" loading={() => 1}>')).toBe(1);
    expect(narrowLayouts('<PageLayout title="A" maxWidth="full">')).toBe(0);
  });

  test("no settings page draws its own card or width", () => {
    const pages = sourceFiles().filter((file) => /<SettingsPageLayout\b/.test(read(file)));
    expect(pages.length).toBeGreaterThan(30);
    const offenders = reachableFrom(pages).flatMap((file) =>
      ownFrame(read(file)).map((own) => `${path.relative(ROOT, file)}: ${own}`),
    );
    expect([...new Set(offenders)]).toEqual([]);
  });

  test("a page below a settings page takes the full width in every state", () => {
    const pages = [...new Set(sourceFiles().flatMap((file) => subPages(file)))];
    expect(pages.length).toBeGreaterThan(5);
    const offenders = pages.filter((file) => narrowLayouts(read(file)) > 0);
    expect(offenders.map((file) => path.relative(ROOT, file))).toEqual([]);
  });
});
