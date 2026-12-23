/**
 * Guard (proposed guard 3 of the 1.0 extensibility audit): the SHAPE of every
 * extension point.
 *
 * - Declared through the object form `createExtensionPoint({ plugin, id,
 *   description, since })` (or `createSingleOwnerExtensionPoint`) with literal values, so the
 *   catalog, the API report and the plugin manager can read them statically.
 * - The id is qualified by the OWNING plugin (`<pluginId>.<name>`): a third
 *   party can tell whose contract it contributes to, and two plugins cannot
 *   declare the same point. The owning plugin id is read from the `-common`
 *   sibling's metadata; the foundation points of `@checkstack/backend-api` are
 *   listed with their reason.
 * - Ids are unique repo-wide.
 *
 * The other halves of the shape are enforced elsewhere: one object argument per
 * handle method (`plugin-facing-object-args.test.ts`), owned registries whose
 * duplicate registration throws naming both plugins (`registry-owned.test.ts`),
 * `Text` labels on contributions (`slot-labels-are-text` and the registry
 * definitions' `Text` types, checked at compile time).
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { declaredIdOf } from "./lib/declared-ids";

const ROOT = path.join(import.meta.dir, "..");

interface Declaration {
  file: string;
  packageDir: string;
  id: string | undefined;
  hasDescription: boolean;
  hasSince: boolean;
  objectForm: boolean;
}

function declarations(): Declaration[] {
  const found: Declaration[] = [];
  for (const file of new Glob("{core,plugins}/*/src/**/*.ts").scanSync({ cwd: ROOT })) {
    if (/\.test\.|node_modules|tsbuild|generated|test-utils|\.d\.ts/.test(file)) continue;
    const text = readFileSync(path.join(ROOT, file), "utf8");
    if (!/createExtensionPoint|createSingleOwnerExtensionPoint/.test(text)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        /^create(SingleOwner)?ExtensionPoint$/.test(node.expression.text)
      ) {
        const arg = node.arguments[0];
        const properties: readonly ts.ObjectLiteralElementLike[] =
          arg && ts.isObjectLiteralExpression(arg) ? arg.properties : [];
        const prop = (name: string) =>
          properties.find(
            (candidate): candidate is ts.PropertyAssignment =>
              ts.isPropertyAssignment(candidate) && candidate.name.getText() === name,
          );
        const description = prop("description")?.initializer;
        found.push({
          file,
          packageDir: file.split("/").slice(0, 2).join("/"),
          objectForm: arg !== undefined && ts.isObjectLiteralExpression(arg),
          id: declaredIdOf({
            call: node,
            root: ROOT,
            dir: path.join(ROOT, file.split("/").slice(0, 2).join("/")),
          }),
          hasDescription:
            description !== undefined &&
            ts.isStringLiteral(description) &&
            description.text.trim().length >= 20,
          hasSince: prop("since") !== undefined,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

function pluginIdOfStem({ stem }: { stem: string }): string | undefined {
  for (const dir of [`core/${stem}-common`, `core/${stem}-backend`, `plugins/${stem}-common`]) {
    for (const name of ["plugin-metadata.ts", "pluginMetadata.ts"]) {
      const full = path.join(ROOT, dir, "src", name);
      if (!existsSync(full)) continue;
      const match = /pluginId:\s*"([^"]+)"/.exec(readFileSync(full, "utf8"));
      if (match) return match[1];
    }
  }
  return undefined;
}

/** Foundation points: owned by the host, not by one plugin's contract package. */
const HOST_POINT_PREFIXES: Record<string, string> = {
  "core/backend-api":
    "Foundation points of `@checkstack/backend-api`: the host (`core`, `cache`, `queue`, `pluginmanager`) and the AI config-validator seam are served by the platform itself, and the package that defines them has no plugin id of its own.",
};

describe("guard: extension point shape", () => {
  const all = declarations();

  it("finds the extension points", () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it("every point uses the object form with a literal id, a description and `since`", () => {
    const bad = all
      .filter((d) => !d.objectForm || d.id === undefined || !d.hasDescription || !d.hasSince)
      .map((d) => `${d.file}: ${d.id ?? "(no literal id)"}`);
    expect(bad).toEqual([]);
  });

  it("every id is qualified by the plugin that owns the contract package", () => {
    const bad: string[] = [];
    for (const d of all) {
      if (!d.id) continue;
      if (d.packageDir in HOST_POINT_PREFIXES) continue;
      const stem = d.packageDir.replace(/^(core|plugins)\//, "").replace(/-(backend-api|backend|common)$/, "");
      const pluginId = pluginIdOfStem({ stem }) ?? stem;
      const prefix = d.id.split(".")[0];
      if (prefix !== pluginId) {
        bad.push(`${d.file}: "${d.id}" is not qualified by its owner "${pluginId}"`);
      }
      if (!/^[a-z][a-z0-9-]*\.[A-Za-z][A-Za-z0-9.-]*$/.test(d.id)) {
        bad.push(`${d.file}: "${d.id}" is not <pluginId>.<name>`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("ids are unique across the repo", () => {
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const d of all) {
      if (!d.id) continue;
      const first = seen.get(d.id);
      if (first) duplicates.push(`${d.id}: ${first} and ${d.file}`);
      else seen.set(d.id, d.file);
    }
    expect(duplicates).toEqual([]);
  });

  it("documents why each host-point exemption exists", () => {
    for (const [dir, reason] of Object.entries(HOST_POINT_PREFIXES)) {
      expect(all.some((d) => d.packageDir === dir)).toBe(true);
      expect(reason.length).toBeGreaterThan(30);
    }
  });
});
