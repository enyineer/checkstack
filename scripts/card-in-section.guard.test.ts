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

/** The second box a component draws, if any: a Card anywhere, or a table with its own surface. */
function ownBox(source: string): string | undefined {
  if (/<Card\b/.test(source)) return "Card";
  const table = /\breturn \(?\s*<DataTable\b(?:(?!\/>)[\s\S])*/.exec(source)?.[0];
  return table !== undefined && !/\bsurface=\{false\}/.test(table) ? "DataTable" : undefined;
}

/** Outside of this batch: the voice pages own it, and may take it out here. */
const REMAINING = new Set(["core/voice-frontend/src/components/SpeechLibrarySection.tsx"]);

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
    const offenders = ["core/*-frontend/src/**/*.tsx", "plugins/*-frontend/src/**/*.tsx"]
      .flatMap((pattern) => [...new Glob(pattern).scanSync({ cwd: ROOT, absolute: true })])
      .filter((file) => !/\.(?:test|stories)\.tsx$/.test(file))
      .flatMap((file) =>
        childrenOfSections(read(file)).flatMap(({ name, from }) => {
          const target = `${path.resolve(path.dirname(file), from)}.tsx`;
          const box = existsSync(target) ? ownBox(read(target)) : undefined;
          return box && !REMAINING.has(path.relative(ROOT, target)) ? [`${path.relative(ROOT, target)}: ${box} (in ${name})`] : [];
        }),
      );
    expect(offenders).toEqual([]);
  });
});
