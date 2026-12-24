/**
 * Guards for lists built on `DataTable`.
 *
 * 1. A list whose filters match nothing says so through `NoResultsState`
 *    ("No systems match" and "Clear filters"). `ListEmptyState` would say
 *    "No systems yet" over a list that has some.
 * 2. The view switch of a list is the `view` prop of its table, which puts it
 *    first in the filter row and keeps it on an empty list. In the page header
 *    it is far from the rows it changes.
 * 3. A list that is all a page or tab has stands on the page itself: a card
 *    around it is a box around a box, and its title repeats the page title.
 *    What the card header held goes into the `toolbar` of the table.
 * 4. A list is a `DataTable`, which turns into cards when it gets narrow. The
 *    bare `Table` scrolls sideways on a phone and needs a second, hand-built
 *    list of cards.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import ts from "typescript";

const ROOT = path.resolve(import.meta.dir, "..");

/** Every JSX element `<name ...>` up to where its attributes end. */
function openingTags({ source, name }: { source: string; name: string }): string[] {
  const tags: string[] = [];
  for (const match of source.matchAll(new RegExp(String.raw`<${name}(?=[\s/>])`, "g"))) {
    let depth = 0;
    let end = match.index;
    for (; end < source.length; end += 1) {
      const char = source[end];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
    }
    tags.push(source.slice(match.index, end));
  }
  return tags;
}

const NO_MATCH = /\bNo [\w\s-]*\bmatch(?:es)?\b|\bmatch(?:es)? (?:your|the current|this|these|the)\b[\w\s]*(?:search|filters?|selection)/;

const saysNoMatch = (source: string) =>
  openingTags({ source, name: "ListEmptyState" }).some((tag) => NO_MATCH.test(tag));

const headerHoldsView = (source: string) =>
  source.includes("<DataTable") &&
  openingTags({ source, name: "PageLayout" }).some((tag) => tag.includes("<SegmentedControl"));

const CARDS = new Set(["Card", "SectionCard", "SettingsSection"]);

/** The outermost cards of a file, and whether a `DataTable` stands in each. */
function outerCards({ source }: { source: string }): Array<{ holdsTable: boolean }> {
  const root = ts.createSourceFile("list.tsx", source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const cards: Array<{ holdsTable: boolean }> = [];
  const tagOf = (node: ts.Node): string | undefined => {
    if (ts.isJsxElement(node)) return node.openingElement.tagName.getText(root);
    return ts.isJsxSelfClosingElement(node) ? node.tagName.getText(root) : undefined;
  };
  const visit = (node: ts.Node, card: { holdsTable: boolean } | undefined): void => {
    const tag = tagOf(node);
    let inside = card;
    if (tag !== undefined && CARDS.has(tag) && !card) {
      inside = { holdsTable: false };
      cards.push(inside);
    }
    if (tag === "DataTable" && inside) inside.holdsTable = true;
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(root, undefined);
  return cards;
}

/** A component that is one of several sections of a page keeps its card. */
const isSection = (file: string) => /(?:Card|Section)\.tsx$/.test(file);

const boxesItsOnlyList = ({ file, source }: { file: string; source: string }) => {
  if (!source.includes("<DataTable") || isSection(file)) return false;
  const cards = outerCards({ source });
  return cards.length === 1 && cards.some((card) => card.holdsTable);
};

/** Tables that are no list of things, or that bring their own narrow layout. */
const OWN_TABLE: Readonly<Record<string, string>> = {
  "core/dashboards-frontend/src/visualizations/TableViz.tsx":
    "A dashboard panel: the columns are whatever the query returns, in a box of a set size.",
  "core/healthcheck-frontend/src/components/result-viewers/CustomResultViewers.tsx":
    "The rows of a SQL query: the columns are whatever the query returns.",
  "core/triage-frontend/src/components/TriageTable.tsx":
    "The triage queue: keyboard rows that open in place and groups. It has cards of its own.",
};

const drawsTable = (source: string) => /<(?:Table|table)[\s>]/.test(source);

const files = [...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT })]
  .filter((file) => !file.startsWith("core/ui/") && !file.includes(".test."))
  .map((file) => ({ file, source: readFileSync(path.join(ROOT, file), "utf8") }));
const matching = (test: (source: string) => boolean) =>
  files.filter(({ source }) => test(source)).map(({ file }) => file).sort();

describe("lists", () => {
  it("no ListEmptyState stands in for a filter without a match", () => {
    expect(matching(saysNoMatch)).toEqual([]);
  });

  it("no page header holds the view switch of a table", () => {
    expect(matching(headerHoldsView)).toEqual([]);
  });

  it("no page or tab puts its only list into a card", () => {
    expect(files.filter(boxesItsOnlyList).map(({ file }) => file).sort()).toEqual([]);
  });

  it("no page draws a table itself", () => {
    expect(matching(drawsTable)).toEqual(Object.keys(OWN_TABLE).sort());
  });

  it("recognizes the patterns", () => {
    expect(drawsTable('<Table density="compact">')).toBe(true);
    expect(drawsTable("<DataTable data={d} /><TableProperties />")).toBe(false);
    expect(saysNoMatch('<ListEmptyState resource="pages" description="No pages match your search." />')).toBe(true);
    expect(saysNoMatch('<ListEmptyState resource="pages" actions={a > b ? <X /> : null} description="Nothing matches the current filters." />')).toBe(true);
    expect(saysNoMatch('<ListEmptyState resource="pages" description="Add one." />')).toBe(false);
    expect(headerHoldsView("<PageLayout actions={<SegmentedControl />}><DataTable /></PageLayout>")).toBe(true);
    expect(headerHoldsView("<PageLayout title='x'><SegmentedControl /><DataTable /></PageLayout>")).toBe(false);
    const boxed = (source: string, file = "src/UsersTab.tsx") => boxesItsOnlyList({ file, source });
    expect(boxed("const a = <Card><CardContent><DataTable data={d} /></CardContent></Card>;")).toBe(true);
    expect(boxed("const a = <><SectionCard title='About' /><Card><DataTable /></Card></>;")).toBe(false);
    expect(boxed("const a = <DataTable renderX={() => <Card />} />;")).toBe(false);
    expect(boxed("const a = <Card><DataTable /></Card>;", "src/OAuthClientsCard.tsx")).toBe(false);
  });
});
