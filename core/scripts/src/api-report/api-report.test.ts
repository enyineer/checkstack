import { afterAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { compareApi } from "./compare";
import { extractApiReports } from "./extract";
import { parseApiReport, serializeApiReport } from "./format";
import { isPluginFacingPackage, reportFileName } from "./generate";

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

describe("which packages are plugin-facing", () => {
  it("covers the foundation packages, every *-common and every *-backend-api", () => {
    for (const name of [
      "@checkstack/frontend-api",
      "@checkstack/backend-api",
      "@checkstack/common",
      "@checkstack/ui",
      "@checkstack/catalog-common",
      "@checkstack/healthcheck-backend-api",
    ]) {
      expect(isPluginFacingPackage({ name })).toBe(true);
    }
    for (const name of ["@checkstack/catalog-backend", "@checkstack/scripts"]) {
      expect(isPluginFacingPackage({ name })).toBe(false);
    }
    expect(reportFileName({ packageName: "@checkstack/catalog-common" })).toBe("catalog-common.api.md");
  });
});
