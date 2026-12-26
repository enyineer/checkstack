import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { findSmallLinks } from "./standalone-links.logic";

const ROOT = path.resolve(import.meta.dir, "..");
const linesOf = (source: string) =>
  findSmallLinks({ source, fileName: "a.tsx" }).map(({ line }) => line);

describe("text links that stand alone", () => {
  test("reports a lone link, a conditional one and a table cell", () => {
    expect(linesOf('const a = <li><Link className={linkClass} to="/a">A</Link></li>;')).toEqual([1]);
    expect(linesOf('const a = <p>{ok && <Link className={cn(linkClass, "x")} to="/a">A</Link>}</p>;')).toEqual([1]);
    expect(linesOf("const cell = (row) => <Link className={linkClass} to={row.href}>A</Link>;")).toEqual([1]);
    expect(linesOf('const a = <p>{x === "a" && <b>1</b>}<a className={linkClass}>A</a></p>;')).toEqual([1]);
  });

  test("accepts a link in a sentence, one with a finger size and an explained one", () => {
    expect(linesOf('const a = <p>See <Link className={linkClass} to="/a">A</Link>.</p>;')).toEqual([]);
    expect(linesOf('const a = <p>{text}{" "}<Link className={linkClass} to="/a">A</Link></p>;')).toEqual([]);
    expect(linesOf('const a = <li><Link className={standaloneLinkClass} to="/a">A</Link></li>;')).toEqual([]);
    expect(linesOf("const a = <li><a className={cn(linkClass, touchTargetHeight)}>A</a></li>;")).toEqual([]);
    expect(linesOf("const A = () => (\n  // sentence-link: ends the description\n  <a className={linkClass}>A</a>\n);")).toEqual([]);
  });

  test("the app gives every one a finger-sized target (`standaloneLinkClass`)", () => {
    const findings: string[] = [];
    for (const pattern of ["core/*/src/**/*.tsx", "plugins/*/src/**/*.tsx"]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        // The kit's own controls are measured in a browser (`storybook:test`).
        if (file.startsWith("core/ui/") || file.includes(".test.")) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        for (const { line } of findSmallLinks({ source, fileName: file })) findings.push(`${file}:${line}`);
      }
    }
    expect(findings).toEqual([]);
  });
});
