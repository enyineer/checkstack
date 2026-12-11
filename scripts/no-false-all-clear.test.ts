import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { findFalseAllClears, type FalseAllClear } from "./no-false-all-clear.logic";

/**
 * Guard: a frontend component never renders its EMPTY state for a read it did
 * not error-handle. A failed read (403, network error, 500) shown as "No open
 * problems" is a false all-clear. Strict: no baseline, no allowlist; a read
 * that provably cannot fail into the empty state carries a
 * `// false-all-clear-safe: <reason>` comment. See
 * `no-false-all-clear.logic.ts`.
 */

const ROOT = join(import.meta.dir, "..");
const FRONTENDS = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
  "core/ui/src/**/*.{ts,tsx}",
];

describe("no false all-clear in the frontend", () => {
  test("every read that can reach an empty state handles its error state", async () => {
    const offenders: FalseAllClear[] = [];
    let scanned = 0;
    for (const pattern of FRONTENDS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        scanned++;
        offenders.push(...findFalseAllClears({ file, source }));
      }
    }
    expect(scanned).toBeGreaterThan(100);
    expect(
      offenders.map((o) => `${o.file}:${o.line} ${o.read} -> ${o.empty}`),
    ).toEqual([]);
  });
});

describe("findFalseAllClears", () => {
  const check = (source: string) =>
    findFalseAllClears({ file: "x.tsx", source }).map((o) => `${o.line} ${o.read} ${o.empty}`);

  test("flags the ProblemsList bug: an empty fallback rendered for a failed read", () => {
    const source = `export function ProblemsList() {
  const client = usePluginClient(ProblemsApi);
  const problems = client.listProblems.useGatedQuery({ limit: 5 });
  if (problems.state === "loading") return <LoadingSpinner />;
  const items = readyData(problems)?.problems ?? [];
  if (items.length === 0) return <EmptyState title="No open problems" />;
  return <List items={items} />;
}`;
    expect(check(source)).toEqual(["3 problems <EmptyState>"]);
  });

  test("flags the line variant: plain 'No ...' text", () => {
    const source = `export function Line() {
  const read = client.listProblems.useGatedQuery({});
  if (read.state !== "ready") return null;
  if (read.data.length === 0) return <p>No open problems</p>;
  return null;
}`;
    expect(check(source)).toEqual(['2 read "No open problems"']);
  });

  test("flags an empty attribute (DataTable emptyTitle) and an empty child declaration", () => {
    const attribute = `function T() {
  const rows = useAllPagesQuery({ pluginId: "p", name: "list", query: c.list, filters: {} });
  return <DataTable data={readyData(rows)?.items ?? []} emptyTitle="No rows" />;
}`;
    expect(check(attribute)).toEqual(["2 rows <DataTable emptyTitle=...>"]);
    const child = `function Empty() { return <ListEmptyState resource="checks" />; }
function Page() {
  const checks = client.list.useGatedQuery({});
  const items = checks.state === "ready" ? checks.data : [];
  return items.length === 0 ? <Empty /> : <List items={items} />;
}`;
    expect(check(child)).toEqual(["3 checks <ListEmptyState> (via <Empty>)"]);
  });

  test("accepts an error branch, a switch and a delegated ladder", () => {
    const branch = `function A() {
  const read = client.list.useGatedQuery({});
  if (read.state === "error") return <QueryErrorState error={read.error} onRetry={read.refetch} />;
  if (read.state !== "ready") return null;
  return read.data.length === 0 ? <EmptyState title="No checks" /> : <List />;
}`;
    const switched = `function B() {
  const read = client.list.useGatedQuery({});
  switch (read.state) {
    case "error": return <QueryErrorState error={read.error} onRetry={read.refetch} />;
    case "ready": return read.data.length ? <List /> : <EmptyState title="None" />;
    default: return null;
  }
}`;
    const delegated = `function C() {
  const read = client.list.useGatedQuery({});
  return <QueryBoundary query={read} empty={{}}>{(d) => <List items={d} />}</QueryBoundary>;
}`;
    expect(check(branch)).toEqual([]);
    expect(check(switched)).toEqual([]);
    expect(check(delegated)).toEqual([]);
  });

  test("readyData() does not count as handling the error", () => {
    const source = `function D() {
  const read = client.list.useGatedQuery({});
  const items = readyData(read) ?? [];
  return items.length ? <List /> : <ListEmptyState resource="checks" />;
}`;
    expect(check(source)).toEqual(["2 read <ListEmptyState>"]);
  });

  test("ignores a read in a declaration without an empty state", () => {
    const source = `function Picker() {
  const read = client.list.useGatedQuery({});
  return <Select options={readyData(read) ?? []} />;
}`;
    expect(check(source)).toEqual([]);
  });

  test("honours the safe marker, and only with a reason", () => {
    const marked = `function E() {
  // false-all-clear-safe: the parent renders this only for a ready read
  const read = client.list.useGatedQuery({});
  return readyData(read)?.length ? <List /> : <EmptyState title="No checks" />;
}`;
    const bare = `function F() {
  // false-all-clear-safe:
  const read = client.list.useGatedQuery({});
  return readyData(read)?.length ? <List /> : <EmptyState title="No checks" />;
}`;
    expect(check(marked)).toEqual([]);
    expect(check(bare)).toEqual(["3 read <EmptyState>"]);
  });
});
