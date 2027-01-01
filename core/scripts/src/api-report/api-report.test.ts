import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { compareApi, packagesReleasedAsMajor } from "./compare";
import { extractApiReports } from "./extract";
import { parseApiReport, serializeApiReport } from "./format";
import { isPublicApiPackage, reportFileName } from "./generate";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function reportOf({ source }: { source: string }) {
  const dir = mkdtempSync(path.join(tmpdir(), "api-report-"));
  dirs.push(dir);
  const file = path.join(dir, "index.ts");
  writeFileSync(file, source);
  const reports = extractApiReports({
    packages: [{ name: "@acme/x", entries: [{ subpath: ".", file }] }],
    root: dir,
  });
  return reports.get("@acme/x")!;
}

const V1 = `
export interface SlotContext { systemId: string }
export type Mode = "a" | "b";
export function defineThing(args: { id: string; label?: string }): { id: string } { return { id: args.id }; }
export const LIMIT = 5 as const;
export class Box { value = 1; private secret = 2; get(): number { return this.value; } }
`;

describe("api report extraction", () => {
  it("records the declaration of every export, including inferred types, without bodies or private members", () => {
    const api = reportOf({ source: V1 })["."]!;
    expect(Object.keys(api)).toEqual(["Box", "LIMIT", "Mode", "SlotContext", "defineThing"]);
    expect(api.SlotContext).toBe("interface SlotContext { systemId: string; }");
    expect(api.Mode).toBe('type Mode = "a" | "b";');
    expect(api.defineThing).toContain("args: { id: string; label?: string; }");
    expect(api.defineThing).not.toContain("return {");
    expect(api.LIMIT).toBe("const LIMIT: 5");
    expect(api.Box).toContain("get(): number");
    expect(api.Box).not.toContain("secret");
  });

  it("prints the same report whatever order the packages are listed in", () => {
    // Union members print in type-creation order, so a package checked first
    // can reorder another's unions. Listing order differs between OSes
    // (directory reads), and CI must match what a Mac generated.
    const dir = mkdtempSync(path.join(tmpdir(), "api-report-order-"));
    dirs.push(dir);
    const first = path.join(dir, "first.ts");
    const second = path.join(dir, "second.ts");
    writeFileSync(first, 'export const u: "x" | "y" = "x";\n');
    writeFileSync(second, 'export const pick: "y" | "z" = "y";\n');
    const a = { name: "@acme/a", entries: [{ subpath: ".", file: first }] };
    const b = { name: "@acme/b", entries: [{ subpath: ".", file: second }] };
    const forward = extractApiReports({ packages: [a, b], root: dir });
    const reversed = extractApiReports({ packages: [b, a], root: dir });
    expect(reversed.get("@acme/a")).toEqual(forward.get("@acme/a"));
    expect(reversed.get("@acme/b")).toEqual(forward.get("@acme/b"));
  });

  it("replaces the repo root only as a path prefix, never inside string literals", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "api-report-root-"));
    dirs.push(dir);
    const file = path.join(dir, "index.ts");
    writeFileSync(file, 'export const MIME: "audio/wav" = "audio/wav";\n');
    const reports = extractApiReports({
      packages: [{ name: "@acme/x", entries: [{ subpath: ".", file }] }],
      root: "/w",
    });
    expect(reports.get("@acme/x")!["."]!.MIME).toBe('const MIME: "audio/wav"');
  });

  it("names a symbol-keyed member without the compiler's running number", () => {
    const branded = `const BRAND: unique symbol = Symbol("b"); export class Coded { readonly [BRAND] = true; }`;
    const alone = reportOf({ source: branded })["."]!.Coded;
    const after = reportOf({ source: `const OTHER: unique symbol = Symbol("o"); ${branded}` })["."]!.Coded;
    expect(alone).toContain("[BRAND]");
    expect(alone).not.toMatch(/@\d/);
    expect(after).toBe(alone);
  });

  it("round-trips through the committed text format", () => {
    const api = reportOf({ source: V1 });
    const text = serializeApiReport({ packageName: "@acme/x", api });
    expect(parseApiReport({ content: text })).toEqual(api);
  });
});

describe("api report base compare", () => {
  const base = reportOf({ source: V1 });

  it("passes when nothing changed or an export was ADDED", () => {
    const added = reportOf({ source: `${V1}\nexport const extra = 1;` });
    expect(compareApi({ packageName: "@acme/x", base, current: base })).toEqual([]);
    expect(compareApi({ packageName: "@acme/x", base, current: added })).toEqual([]);
  });

  it("fails on a removed export", () => {
    const current = reportOf({ source: V1.replace("export type Mode", "type Mode") });
    expect(compareApi({ packageName: "@acme/x", base, current })).toMatchObject([
      { name: "Mode", kind: "removed" },
    ]);
  });

  it("fails on a changed declaration (a new REQUIRED field, a narrowed parameter)", () => {
    const current = reportOf({
      source: V1.replace("systemId: string }", "systemId: string; teamId: string }").replace(
        "label?: string",
        "label: string",
      ),
    });
    const changes = compareApi({ packageName: "@acme/x", base, current });
    expect(changes.map((change) => [change.name, change.kind]).toSorted()).toEqual([
      ["SlotContext", "changed"],
      ["defineThing", "changed"],
    ]);
  });
});

describe("which packages are reported", () => {
  it("the ones that say plugin authors compile against them", () => {
    const pkg = (publicApi?: boolean) => ({
      name: "@checkstack/anything",
      checkstack: publicApi === undefined ? {} : { publicApi },
    });
    expect(isPublicApiPackage({ pkg: pkg(true) })).toBe(true);
    expect(isPublicApiPackage({ pkg: pkg(false) })).toBe(false);
    expect(isPublicApiPackage({ pkg: pkg() })).toBe(false);
    expect(isPublicApiPackage({ pkg: { name: "@checkstack/catalog-common" } })).toBe(false);
    expect(reportFileName({ packageName: "@checkstack/catalog-common" })).toBe("catalog-common.api.md");
  });
});

describe("packagesReleasedAsMajor", () => {
  it("reads the packages a pending changeset announces a break of", () => {
    expect([
      ...packagesReleasedAsMajor({
        changesets: [
          '---\n"@checkstack/ui": major\n"@checkstack/common": patch\n---\n\nText with "@checkstack/x": major',
          "---\n'@checkstack/queue-api': major\n---\n",
        ],
      }),
    ]).toEqual(["@checkstack/ui", "@checkstack/queue-api"]);
  });
});

describe("exports of a library", () => {
  const reportWith = ({ library, shape }: { library: string; shape: string }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "api-report-library-"));
    dirs.push(dir);
    const home = path.join(dir, "node_modules", library);
    mkdirSync(home, { recursive: true });
    writeFileSync(path.join(home, "package.json"), JSON.stringify({ name: library, types: "index.d.ts" }));
    writeFileSync(path.join(home, "index.d.ts"), `export interface Page { ${shape} }\n`);
    const file = path.join(dir, "index.ts");
    writeFileSync(file, `export type { Page } from "${library}";\n`);
    return extractApiReports({
      packages: [{ name: "@acme/x", entries: [{ subpath: ".", file }] }],
      root: dir,
    }).get("@acme/x")!;
  };
  const changes = (base: string, current: string) =>
    compareApi({
      packageName: "@acme/x",
      base: { ".": { Page: base } },
      current: { ".": { Page: current } },
    });

  it("are recorded by name, so a new release of the library is no change of ours", () => {
    const before = reportWith({ library: "driver", shape: "goto(): void" });
    expect(before["."]!.Page).toBe("re-export: Page of driver");
    expect(reportWith({ library: "driver", shape: "goto(to?: string): void" })).toEqual(before);
  });

  it("keep their shape when the library is part of the plugin contract", () => {
    expect(reportWith({ library: "zod", shape: "goto(): void" })["."]!.Page).toContain("goto(): void");
  });

  it("compare as the same with a report that copied the declaration, and with nothing else", () => {
    const line = "re-export: Page of driver";
    expect(changes("interface Page { goto(): void; }", line)).toEqual([]);
    expect(changes("interface Other { goto(): void; }", line)).toHaveLength(1);
    expect(changes("re-export: Page of other-driver", line)).toHaveLength(1);
    expect(changes(line, "interface Page { goto(): void; }")).toHaveLength(1);
  });
});
