/**
 * Guard (proposed guard 6 of the 1.0 extensibility audit): no closed union
 * duplicates a registry.
 *
 * `z.enum([...])` and a string-literal union type that LIST the ids a registry
 * holds (the qualified ids in `registry-id-stability.snapshot.json`, or the ids
 * of plugins) close what a plugin must be able to extend: a third party's
 * contribution is rejected by the wire schema, or silently narrowed by the
 * type, until the platform edits the union. The registry is the source of
 * truth; the schema should be a plain string validated against it (the open
 * `qualifiedIdSchema` form).
 *
 * A union is flagged when TWO OR MORE of its members are registered ids or
 * plugin ids. Allowed ones are listed with the reason the set is closed for a
 * reason that is not a registry.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = path.join(import.meta.dir, "..");

function registeredIds(): Set<string> {
  const snapshot = JSON.parse(
    readFileSync(path.join(ROOT, "scripts/registry-id-stability.snapshot.json"), "utf8"),
  ) as { ids: Record<string, string[]> };
  return new Set(
    Object.values(snapshot.ids)
      .flat()
      // A qualified id (`plugin.thing`, `plugin-sub.thing`) names a contributor;
      // bare words such as "building" are ids of docs/skills, ordinary words.
      .filter((id) => id.includes(".")),
  );
}

function pluginIds(): Set<string> {
  const ids = new Set<string>();
  for (const manifest of new Glob("{core,plugins}/*/package.json").scanSync({ cwd: ROOT })) {
    const dir = path.dirname(manifest);
    for (const name of ["plugin-metadata.ts", "pluginMetadata.ts"]) {
      const full = path.join(ROOT, dir, "src", name);
      if (!existsSync(full)) continue;
      const match = /pluginId:\s*"([^"]+)"/.exec(readFileSync(full, "utf8"));
      // Only ids with a hyphen or dot are unambiguous; "catalog" is also a word.
      if (match && /[-.]/.test(match[1]!)) ids.add(match[1]!);
    }
  }
  return ids;
}

/** `<file>` -> why the closed set is not a registry. */
const ALLOWED: ReadonlyArray<{ file: string; reason: string }> = [];

export function closedUnions({
  code,
  file,
}: {
  code: string;
  file: string;
}): Array<{ members: string[]; line: number }> {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const out: Array<{ members: string[]; line: number }> = [];
  const add = (members: string[], node: ts.Node) =>
    out.push({
      members,
      line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
    });
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText().endsWith("enum") &&
      node.arguments[0] &&
      ts.isArrayLiteralExpression(node.arguments[0])
    ) {
      add(node.arguments[0].elements.filter(ts.isStringLiteral).map((e) => e.text), node);
    }
    if (ts.isUnionTypeNode(node)) {
      const members = node.types
        .map((type) =>
          ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal)
            ? type.literal.text
            : undefined,
        )
        .filter((member): member is string => member !== undefined);
      add(members, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

describe("guard: no closed union duplicates a registry", () => {
  const known = new Set([...registeredIds(), ...pluginIds()]);

  it("detects a union that lists registered ids or plugin ids", () => {
    expect(known.size).toBeGreaterThan(50);
    const sample = closedUnions({
      code: `
        const a = z.enum(["healthcheck-http", "healthcheck-tcp"]);
        type B = "notification-slack" | "notification-teams" | "other";
        const ok = z.enum(["low", "high"]);
      `,
      file: "y.ts",
    });
    expect(
      sample.map(({ members }) => members.filter((member) => known.has(member))),
    ).toEqual([
      ["healthcheck-http", "healthcheck-tcp"],
      ["notification-slack", "notification-teams"],
      [],
    ]);
  });

  it("no source closes a union over registered ids or plugin ids", () => {
    const offenders: string[] = [];
    for (const file of new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT })) {
      if (/\.test\.|node_modules|tsbuild|generated|stories|test-utils|test-support/.test(file)) continue;
      if (ALLOWED.some((entry) => entry.file === file)) continue;
      const code = readFileSync(path.join(ROOT, file), "utf8");
      for (const { members, line } of closedUnions({ code, file })) {
        const hit = members.filter((member) => known.has(member));
        if (hit.length >= 2) offenders.push(`${file}:${line} ${JSON.stringify(hit)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps no stale allow-list entry", () => {
    for (const entry of ALLOWED) {
      expect(existsSync(path.join(ROOT, entry.file))).toBe(true);
      expect(entry.reason.length).toBeGreaterThan(30);
    }
  });
});
