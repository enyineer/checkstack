import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { findWrappingDateCells } from "./no-wrapping-date-cell.logic";

const ROOT = join(import.meta.dir, "..");
const SOURCES = ["core/*-frontend/src/**/*.tsx", "plugins/*-frontend/src/**/*.tsx"];

describe("findWrappingDateCells", () => {
  const find = (source: string) => findWrappingDateCells({ file: "x.tsx", source });

  test("flags a bare date cell and a span without nowrap", () => {
    expect(find(`{\n  cell: (r) => formatDate(r.at),\n},`)).toHaveLength(1);
    expect(
      find(`{\n  cell: (r) => (\n    <span className="text-sm">{formatDateTime(r.at)}</span>\n  ),\n},`),
    ).toHaveLength(1);
  });

  test("accepts DateTimeText, nowrap on the element, or on cellClassName", () => {
    expect(find(`{\n  cell: (r) => <DateTimeText value={r.at} />,\n},`)).toHaveLength(0);
    expect(
      find(`{\n  cell: (r) => <span className="whitespace-nowrap">{formatDate(r.at)}</span>,\n},`),
    ).toHaveLength(0);
    expect(
      find(`{\n  cellClassName: "whitespace-nowrap",\n  cell: (r) => formatDate(r.at),\n},`),
    ).toHaveLength(0);
  });
});

describe("no wrapping date cell", () => {
  test("every table column that formats a date keeps it on one line", async () => {
    const offenders: string[] = [];
    let scanned = 0;
    for (const pattern of SOURCES) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx$/.test(file)) continue;
        scanned++;
        const source = readFileSync(join(ROOT, file), "utf8");
        for (const hit of findWrappingDateCells({ file, source })) {
          offenders.push(`${hit.file}:${hit.line}`);
        }
      }
    }
    expect(scanned).toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });
});
