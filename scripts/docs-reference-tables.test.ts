import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as ts from "typescript";
import { coreHooks } from "../core/backend-api/src/hooks";
import { IT_SERVICE_NAMES } from "../core/test-utils-backend/src/it/services";

/**
 * Tables of the developer guide that list "all of them": each has a row for
 * every member the code has, and no row for one it does not have.
 */
const root = path.resolve(import.meta.dir, "..");
const read = (file: string): string => readFileSync(path.join(root, file), "utf8");
const page = (name: string): string => read(`docs/src/content/docs/developer-guide/${name}`);

/** First cell of every row of the first table below a heading or a phrase. */
function firstCells({ text, after }: { text: string; after: string }): string[] {
  const start = text.indexOf(after);
  if (start === -1) throw new Error(`"${after}" is not on the page`);
  const lines = text.slice(start).split("\n");
  const first = lines.findIndex((line) => line.startsWith("|"));
  const rest = lines.slice(first);
  const end = rest.findIndex((line) => !line.startsWith("|"));
  return rest
    .slice(2, end === -1 ? undefined : end)
    .map((line) => /^\| *`(\w[\w.-]*)/.exec(line)?.[1] ?? line);
}

/** Member names of an interface or an object type. */
function membersOf({ file, type }: { file: string; type: string }): string[] {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.ESNext, true);
  const names: string[] = [];
  source.forEachChild((node) => {
    const members = ts.isInterfaceDeclaration(node)
      ? node.members
      : ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type)
        ? node.type.members
        : undefined;
    if (!members || !("name" in node) || (node.name as ts.Identifier).text !== type) return;
    names.push(...members.flatMap((member) => (member.name ? [member.name.getText()] : [])));
  });
  if (names.length === 0) throw new Error(`${type} is not in ${file}`);
  return names;
}

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].toSorted();

describe("tables of the developer guide", () => {
  it("backend/plugins.md lists every method of env", () => {
    const methods = membersOf({ file: "core/backend-api/src/plugin-system.ts", type: "BackendPluginRegistry" });
    const listed = firstCells({ text: page("backend/plugins.md"), after: "## The `env` registration API" });
    expect(sorted(listed)).toEqual(sorted(methods));
  });

  it("backend/plugins.md lists every core hook", () => {
    const listed = firstCells({ text: page("backend/plugins.md"), after: "### Core hooks" });
    expect(sorted(listed)).toEqual(sorted(Object.keys(coreHooks)));
  });

  it("frontend/plugins.md lists every field of a frontend plugin", () => {
    const fields = membersOf({ file: "core/frontend-api/src/plugin.ts", type: "FrontendPlugin" });
    const text = page("frontend/plugins.md");
    const listed = firstCells({ text: text.slice(text.indexOf("| `routes` |") - 200), after: "|" });
    expect(sorted([...listed, "metadata"])).toEqual(sorted(fields));
  });

  it("testing/real-protocol-tests.md lists every compose service", () => {
    const compose = read("docker-compose-it.yml");
    const services = [...compose.slice(compose.indexOf("\nservices:")).matchAll(/^ {2}([a-z][\w-]*):$/gm)].map((m) => m[1]);
    // The page explains k3s, which has a compose profile of its own, below the table.
    const listed = firstCells({ text: page("testing/real-protocol-tests.md"), after: "## The compose stack" });
    expect(sorted([...listed, "k3s"])).toEqual(sorted(services));
  });

  it("testing/real-protocol-tests.md shows every entry of itServices", () => {
    const shown = [...page("testing/real-protocol-tests.md").matchAll(/^itServices\.(\w+)/gm)].map((m) => m[1]);
    expect(sorted(shown)).toEqual(sorted(IT_SERVICE_NAMES));
  });

  it("tooling/ci.md lists every workflow", () => {
    const listed = [...page("tooling/ci.md").matchAll(/^\| `([\w-]+\.yml)` \|/gm)].map((m) => m[1]);
    expect(sorted(listed)).toEqual(sorted(readdirSync(path.join(root, ".github/workflows"))));
  });
});
