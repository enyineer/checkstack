import { describe, expect, test } from "bun:test";
import {
  allowProblems,
  baselineFromCounts,
  compareToBaseline,
  dateFnsImports,
  findOpeningTags,
  lowerBaseline,
  openingTag,
  parseAllowComments,
  scanSource,
  TS_FILE_RULES,
  stripComments,
  totalsPerRule,
} from "./ui-kit-consistency.logic";

const count = ({ source, rule }: { source: string; rule: string }): number =>
  scanSource({ source }).counts[rule] ?? 0;

describe("stripComments", () => {
  test("blanks line and block comments but keeps newlines and offsets", () => {
    const source = "a // x <button className>\nb /* <dl>\n</dl> */ c";
    const stripped = stripComments({ source });
    expect(stripped).toHaveLength(source.length);
    expect(stripped.split("\n")).toHaveLength(3);
    expect(stripped).not.toContain("button");
    expect(stripped).not.toContain("<dl>");
    expect(stripped).toContain("a ");
    expect(stripped).toContain(" c");
  });
  test("a URL scheme is not a comment", () => {
    expect(stripComments({ source: 'const u = "https://x.test"; <button className="a">' })).toContain(
      "<button",
    );
  });
});

describe("openingTag", () => {
  test("ends at the first > outside braces and quotes", () => {
    const source = `<button onClick={() => setOpen(true)} title="a > b" className="x">Open</button>`;
    expect(openingTag({ source, start: 0 })).toBe(
      `<button onClick={() => setOpen(true)} title="a > b" className="x">`,
    );
  });
  test("findOpeningTags ignores longer tag names", () => {
    const tags = findOpeningTags({ source: "<button/> <buttonGroup> <button a>", names: ["button"] });
    expect(tags).toHaveLength(2);
  });
});

describe("rules", () => {
  test("raw-button counts only buttons that carry a className", () => {
    expect(
      count({
        rule: "raw-button",
        source: `<button type="button" className="x">a</button>\n<button onClick={f}>b</button>\n<Button className="y" />`,
      }),
    ).toBe(1);
  });
  test("raw-button sees a multi-line tag", () => {
    expect(
      count({
        rule: "raw-button",
        source: `<button\n  type="button"\n  className={cn("a", b && "c")}\n>x</button>`,
      }),
    ).toBe(1);
  });
  test("simple element rules", () => {
    const source = `<dl></dl><details></details><table></table><pre></pre><kbd/><textarea/><input type="radio" />`;
    for (const rule of ["raw-dl", "raw-details", "raw-table", "raw-pre", "raw-kbd", "raw-textarea", "raw-radio"]) {
      expect(count({ rule, source })).toBe(1);
    }
  });
  test("raw-clipboard", () => {
    expect(count({ rule: "raw-clipboard", source: "await navigator.clipboard.writeText(x);" })).toBe(1);
  });
  test("a hit inside a comment does not count", () => {
    expect(count({ rule: "raw-table", source: "// a <table> here\n/* <table> */" })).toBe(0);
  });
  test("date-fns relative and format are counted as CALLS of imported names", () => {
    const source = `import { format, formatDistanceToNow as ago, addDays } from "date-fns";\nago(a); ago(b); format(c, "PP"); addDays(d, 1); x.format(e);`;
    expect(count({ rule: "date-fns-relative", source })).toBe(2);
    expect(count({ rule: "date-fns-format", source })).toBe(1);
  });
  test("a local format() without a date-fns import is not counted", () => {
    expect(count({ rule: "date-fns-format", source: "const out = format(value);" })).toBe(0);
  });
  test("dateFnsImports reads named, aliased and subpath default imports", () => {
    expect(dateFnsImports({ source: `import { format as f } from "date-fns";` })).toEqual([["format", "f"]]);
    expect(dateFnsImports({ source: `import formatDistance from "date-fns/formatDistance";` })).toEqual([
      ["formatDistance", "formatDistance"],
    ]);
  });
  test("hardcoded-locale", () => {
    expect(count({ rule: "hardcoded-locale", source: `n.toLocaleString("en-US"); new Intl.DateTimeFormat("en-US");` })).toBe(2);
    expect(count({ rule: "hardcoded-locale", source: `n.toLocaleString(undefined);` })).toBe(0);
  });
  test("status-fill-as-text ignores the -text and -foreground tokens", () => {
    const source = `"text-status-ok" "text-status-warn-text" "hover:text-status-down" "text-status-up-foreground"`;
    expect(count({ rule: "status-fill-as-text", source })).toBe(2);
  });
  test("tinted-status-fill flags a tint but not a solid or an opaque hover", () => {
    const source = `"bg-warning/10" "bg-status-down/5" "bg-destructive/90" "bg-status-ok" "bg-primary/90"`;
    expect(count({ rule: "tinted-status-fill", source })).toBe(2);
  });
  test("hover-drift", () => {
    expect(count({ rule: "hover-drift", source: `"hover:bg-accent hover:bg-muted hover:bg-hover"` })).toBe(2);
  });
  test("spin-outside-spinner", () => {
    expect(count({ rule: "spin-outside-spinner", source: `"size-4 animate-spin"` })).toBe(1);
  });
  test("field-error-p needs a small size AND the destructive colour on a p/span/div", () => {
    const source = `<p className="text-xs text-destructive">a</p>\n<span className="text-sm text-status-down-text">b</span>\n<p className="text-sm text-muted-foreground">c</p>\n<p className="text-destructive">d</p>`;
    expect(count({ rule: "field-error-p", source })).toBe(2);
  });
  test("loading-paragraph", () => {
    expect(count({ rule: "loading-paragraph", source: `<p>Loading teams...</p><p>Checking…</p><p>Loaded</p>` })).toBe(2);
  });
  test("raw-subheading only with a className", () => {
    expect(count({ rule: "raw-subheading", source: `<h3 className="text-sm">a</h3><h4>b</h4>` })).toBe(1);
  });
  test("bordered-surface needs radius, border, an opaque fill and padding", () => {
    const hit = `<div className="rounded-md border border-border bg-card p-3">`;
    expect(count({ rule: "bordered-surface", source: hit })).toBe(1);
    expect(count({ rule: "bordered-surface", source: `<div className="rounded-md border border-border bg-card">` })).toBe(0);
    expect(count({ rule: "bordered-surface", source: `<div className="rounded-md bg-card p-3">` })).toBe(0);
    expect(count({ rule: "bordered-surface", source: `<div className="rounded-md border-b bg-card p-3">` })).toBe(0);
  });
  test("local-back-link", () => {
    expect(count({ rule: "local-back-link", source: `const BackLink = () => null;\n<Link to="/x"><ArrowLeft />Back</Link>` })).toBe(2);
  });
});

describe("ui-kit-allow", () => {
  test("parses line and JSX comments", () => {
    const allows = parseAllowComments({
      source: `// ui-kit-allow: raw-pre diff rendering\n{/* ui-kit-allow: raw-table viz-driven table */}\n// ui-kit-allow: raw-kbd`,
    });
    expect(allows).toEqual([
      { line: 1, rule: "raw-pre", reason: "diff rendering" },
      { line: 2, rule: "raw-table", reason: "viz-driven table" },
      { line: 3, rule: "raw-kbd", reason: "" },
    ]);
  });
  test("an allow on the line above or the same line exempts the hit", () => {
    expect(count({ rule: "raw-pre", source: `// ui-kit-allow: raw-pre diff rendering\n<pre className="x" />` })).toBe(0);
    expect(count({ rule: "raw-pre", source: `<pre className="x" /> {/* ui-kit-allow: raw-pre diff rendering */}` })).toBe(0);
  });
  test("an allow two lines away, or for another rule, does not exempt", () => {
    expect(count({ rule: "raw-pre", source: `// ui-kit-allow: raw-pre diff rendering\n\n<pre />` })).toBe(1);
    expect(count({ rule: "raw-pre", source: `// ui-kit-allow: raw-kbd keys here\n<pre />` })).toBe(1);
  });
  test("an allow without a reason neither exempts nor passes", () => {
    const source = `// ui-kit-allow: raw-pre\n<pre />`;
    expect(count({ rule: "raw-pre", source })).toBe(1);
    expect(scanSource({ source }).allowProblems).toHaveLength(1);
  });
  test("an allow naming an unknown rule is a problem", () => {
    expect(allowProblems({ allows: [{ line: 1, rule: "nope", reason: "because" }] })).toHaveLength(1);
  });
});

describe("links, wrapping and stored values", () => {
  const count = (source: string, rule: string) => scanSource({ source }).counts[rule] ?? 0;

  test("unmarked-link: ink links and hover-only underlines, not linkClass-like strings", () => {
    expect(count('<a className="text-primary hover:underline">x</a>', "unmarked-link")).toBe(1);
    expect(count('<a className="text-sm text-primary underline underline-offset-2">x</a>', "unmarked-link")).toBe(1);
    expect(count('<a className="text-link hover:underline">x</a>', "unmarked-link")).toBe(1);
    expect(count('<a className="text-link underline underline-offset-2 hover:decoration-2">x</a>', "unmarked-link")).toBe(0);
    expect(count('<a className={linkClass}>x</a>', "unmarked-link")).toBe(0);
    expect(count('<p className="text-primary">x</p>', "unmarked-link")).toBe(0);
    expect(count('<p className="text-primary-foreground underline">x</p>', "unmarked-link")).toBe(0);
  });

  test("raw-enum-text: an underscore swapped for a space", () => {
    expect(count('<b>{status.replace("_", " ")}</b>', "raw-enum-text")).toBe(1);
    expect(count('<b>{status.replaceAll("_", " ")}</b>', "raw-enum-text")).toBe(1);
    expect(count('<b>{status.replaceAll(/_/g, " ")}</b>', "raw-enum-text")).toBe(1);
    // A locale tag is no text for a person.
    expect(count('const tag = code.replace("_", "-");', "raw-enum-text")).toBe(0);
  });

  test("break-all in a class string or a variant", () => {
    expect(count('<p className="break-all font-mono">x</p>', "break-all")).toBe(1);
    expect(count('<p className="[&_code]:break-all">x</p>', "break-all")).toBe(1);
    expect(count('<p className="[overflow-wrap:anywhere]">x</p>', "break-all")).toBe(0);
  });

  test("disclosure-without-chevron: a trigger in a file that draws no chevron", () => {
    expect(count("<Button {...more.triggerProps}>More</Button>", "disclosure-without-chevron")).toBe(1);
    expect(count("<Button {...more.triggerProps}>More<ChevronDown /></Button>", "disclosure-without-chevron")).toBe(0);
  });
});

describe("ratchet baselines", () => {
  const baseline = { "raw-pre": { "src/a.tsx": 2, "src/b.tsx": 1 } };

  test("equal counts pass", () => {
    expect(compareToBaseline({ baseline, actual: { "raw-pre": { "src/a.tsx": 2, "src/b.tsx": 1 } } })).toEqual([]);
  });
  test("a higher count and a new file fail as raised", () => {
    const failures = compareToBaseline({
      baseline,
      actual: { "raw-pre": { "src/a.tsx": 3, "src/b.tsx": 1, "src/c.tsx": 1 } },
    });
    expect(failures.map((f) => [f.kind, f.file, f.baseline, f.actual])).toEqual([
      ["raised", "src/a.tsx", 2, 3],
      ["raised", "src/c.tsx", 0, 1],
    ]);
  });
  test("a lower count and a vanished file fail as stale", () => {
    const failures = compareToBaseline({ baseline, actual: { "raw-pre": { "src/a.tsx": 1 } } });
    expect(failures.map((f) => [f.kind, f.file])).toEqual([
      ["stale", "src/a.tsx"],
      ["stale", "src/b.tsx"],
    ]);
  });
  test("an unknown rule in a baseline fails", () => {
    expect(compareToBaseline({ baseline: { nope: { "src/a.tsx": 1 } }, actual: {} })[0]?.kind).toBe("unknown-rule");
  });
  test("lowerBaseline only lowers, never raises or adds, and drops zeros", () => {
    const lowered = lowerBaseline({
      baseline,
      actual: { "raw-pre": { "src/a.tsx": 1, "src/c.tsx": 4 } },
    });
    expect(lowered).toEqual({ "raw-pre": { "src/a.tsx": 1 } });
    const raised = lowerBaseline({ baseline, actual: { "raw-pre": { "src/a.tsx": 9, "src/b.tsx": 1 } } });
    expect(raised).toEqual(baseline);
  });
  test("baselineFromCounts and totalsPerRule", () => {
    const counts = { "raw-pre": { "src/a.tsx": 2, "src/b.tsx": 1 }, "raw-kbd": { "src/a.tsx": 0 } };
    expect(baselineFromCounts({ actual: counts })).toEqual({ "raw-pre": { "src/a.tsx": 2, "src/b.tsx": 1 } });
    expect(totalsPerRule({ counts })).toEqual({ "raw-pre": 3, "raw-kbd": 0 });
  });
});

describe("plain .ts files", () => {
  test("only the date and locale rules apply, so logic modules cannot bypass the display time zone", () => {
    const source = [
      'import { format } from "date-fns";',
      'export const a = (d: Date) => format(d, "d MMM");',
      'export const b = (n: number) => n.toLocaleString("en-US");',
      'const className = "text-destructive text-sm";',
    ].join("\n");
    const result = scanSource({ source, onlyRules: TS_FILE_RULES });
    expect(result.counts).toEqual({ "date-fns-format": 1, "hardcoded-locale": 1 });
  });
});
