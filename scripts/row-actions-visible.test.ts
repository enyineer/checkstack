/**
 * Guards for buttons people can neither see nor press, and for raw names of
 * measured fields. The anomaly card of a system had all three faults:
 *
 * 1. A button that appears only on hover does not exist on a touch screen. It is
 *    always visible, or gets `[@media(hover:none)]:opacity-100`.
 * 2. A button inside a link is invalid HTML: one tap does two things, and a
 *    keyboard stops twice. A button that leads somewhere is
 *    `<Button asChild><Link/></Button>`; the buttons of a row stand beside its
 *    link (`DataTable` does that).
 * 3. "latencyMs" is the stored name of a field. `parseFieldPath` has its label.
 *
 * And for the SLO panel: a state in a dashboard table has the `status` type, so
 * it is drawn with its sign and color and not as plain text; and a number is
 * never drawn with `FormError`, which is announced as the error of a form.
 */
import { Glob } from "bun";
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

const sources = [...new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync(ROOT)]
  .filter((file) => !/\.(?:test|stories|d)\.tsx?$/.test(file) && !file.includes("/generated/"))
  .map((file) => ({
    file,
    source: readFileSync(path.join(ROOT, file), "utf8")
      .replaceAll(/\/\*[\s\S]*?\*\//g, "")
      .replaceAll(/^\s*\/\/.*$/gm, ""),
  }));

const offenders = (isWrong: (source: string) => boolean) =>
  sources.filter(({ source }) => isWrong(source)).map(({ file }) => file);

const hoverOnlyButton = (source: string) =>
  [...source.matchAll(/<(?:Button|button|IconButton|RowAction)\b[\s\S]*?<\//g)].some(
    ([tag]) =>
      /(?<![:-])opacity-0\b[^"'`]*group-hover[^"'`]*:opacity-100/.test(tag) &&
      !tag.includes("[@media(hover:none)]:opacity-100"),
  );

const buttonInLink = (source: string) =>
  [...source.matchAll(/<Link\b(?:[^<>]|=>)*>([\s\S]*?)<\/Link>/g)].some(([, inside]) =>
    /<(?:Button|button|IconButton|RowAction|Toggle|Input|input|a)\b/.test(inside ?? ""),
  );

const rawFieldName = (source: string) =>
  /\b(?:name|label|title|text|body|message|description|summary|lastResult|detail):\s*`[^`]*\$\{[^}(]*\bfieldPath\}/.test(source) ||
  />\s*\{(?:\w+\.)*fieldPath\}\s*</.test(source);

const stateAsText = (source: string) =>
  /\{\s*key: "(?:status|state|health)",[^}]*type: "(?!status")/.test(source);

const formErrorAsValue = (source: string) =>
  /<(?:StatTile|KpiValue)\b(?:(?!\/>)[\s\S])*<FormError\b/.test(source);

describe("buttons are visible and stand on their own", () => {
  it("finds the faults it looks for", () => {
    expect(hoverOnlyButton('<Button className="h-7 opacity-0 group-hover:opacity-100">x</Button>')).toBe(true);
    expect(hoverOnlyButton('<Button className="h-7">x</Button>')).toBe(false);
    expect(
      hoverOnlyButton('<Button className="opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100">x</Button>'),
    ).toBe(false);
    expect(buttonInLink('<Link to={a}>\n <Button size="sm">Go</Button></Link>')).toBe(true);
    expect(buttonInLink('<Link to="/" onClick={() => go()}><Button>Go</Button></Link>')).toBe(true);
    expect(buttonInLink('<Button asChild><Link to={a}>Go</Link></Button>')).toBe(false);
    expect(rawFieldName("name: `Unusual ${row.fieldPath}`,")).toBe(true);
    expect(rawFieldName("<td>{row.fieldPath}</td>")).toBe(true);
    expect(rawFieldName("name: `${parseFieldPath(row.fieldPath).label} is unusual`,")).toBe(false);
    expect(stateAsText('{ key: "status", label: "Status", type: "string" }')).toBe(true);
    expect(stateAsText('{ key: "status", label: "Status", type: "status" }')).toBe(false);
    expect(formErrorAsValue('<StatTile value={<FormError>2 x</FormError>} />')).toBe(true);
    expect(sources.length).toBeGreaterThan(2000);
  });

  it("no button appears only on hover", () => {
    expect(offenders(hoverOnlyButton)).toEqual([]);
  });

  it("no button stands inside a link", () => {
    expect(offenders(buttonInLink)).toEqual([]);
  });

  it("no text shows the stored name of a measured field", () => {
    // `fieldPath` is also a path in a GitOps file; only the one of an anomaly counts.
    expect(offenders((source) => source.includes("nomaly") && rawFieldName(source))).toEqual([]);
  });

  it("a state in a dashboard table has the status type", () => {
    expect(offenders(stateAsText)).toEqual([]);
  });

  it("no number is drawn as the error of a form", () => {
    expect(offenders(formErrorAsValue)).toEqual([]);
  });
});
