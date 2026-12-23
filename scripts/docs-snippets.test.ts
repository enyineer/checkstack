import { describe, expect, it } from "bun:test";
import path from "node:path";
import {
  checkSnippets,
  contributionsInRegister,
  developerGuide,
  extractSnippets,
  loadSnippets,
} from "./docs-snippets.logic";

/**
 * Every ```ts and ```tsx block of the developer guide compiles against the
 * packages of this repository. What an author has to know:
 *
 * - Write the code a reader can copy. Imports, a wrapping function and names
 *   that belong to the reader (`myService`) may be left out.
 * - Leave required members out with a comment: `// ... label and config`.
 * - The packages of the reader are called `@acme/...`.
 * - Something that is no TypeScript gets another fence (`text`, `sql`).
 * - A block that must not be checked says why:
 *   ```ts fragment="shows a mistake the compiler reports"
 */
const root = path.resolve(import.meta.dir, "..");
const guide = loadSnippets({ directory: developerGuide({ root }) });
const TIMEOUT_MS = 180_000;

/** One program for all examples: each is a page of its own. */
const checkExamples = async (examples: Record<string, string>): Promise<Record<string, number>> => {
  const snippets = Object.entries(examples).flatMap(([page, code]) =>
    extractSnippets({ page, source: `\`\`\`ts\n${code}\n\`\`\`` }),
  );
  const { errors } = await checkSnippets({ root, snippets });
  return Object.fromEntries(
    Object.keys(examples).map((page) => [page, errors.filter((error) => error.page === page).length]),
  );
};

describe("code blocks of the developer guide", () => {
  it(
    "compile against the workspace",
    async () => {
      const { errors } = await checkSnippets({ root, snippets: guide });
      expect(errors.map(({ page, line, message }) => `${page}:${line} ${message}`)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it("contribute to other plugins from init, never from register", () => {
    expect(contributionsInRegister({ snippets: guide }).map(({ page, line }) => `${page}:${line}`)).toEqual([]);
  });

  it("are found at all", () => {
    expect(guide.length).toBeGreaterThan(1000);
  });

  it("give a reason when they are not checked", () => {
    const silent = guide.filter(({ fragment }) => fragment !== undefined && fragment.trim().length < 10);
    expect(silent.map(({ page, line }) => `${page}:${line}`)).toEqual([]);
  });
});

describe("contributionsInRegister", () => {
  const linesOf = (code: string) =>
    contributionsInRegister({ snippets: [{ page: "p.md", line: 1, language: "ts", code }] }).map(({ line }) => line);

  it("reports a contribution in the body of register", () => {
    expect(linesOf("createBackendPlugin({\n  register(env) {\n    env.getExtensionPoint(point).register(mine);\n  },\n});")).toEqual([3]);
  });

  it("accepts one in init", () => {
    expect(
      linesOf("createBackendPlugin({ register(env) { env.registerInit({ init: async () => { env.getExtensionPoint(point).register(mine); } }); } });"),
    ).toEqual([]);
  });
});

describe("extractSnippets", () => {
  it("reads blocks in lists and quotes, their line and their fragment reason", () => {
    const source = [
      "Text",
      "1. Step",
      "",
      "   ```ts",
      "   const a = 1;",
      "   ```",
      "",
      "> ```tsx fragment=\"shows an error\"",
      "> <a />",
      "> ```",
      "```bash",
      "ls",
      "```",
    ].join("\n");
    expect(extractSnippets({ page: "p.md", source })).toEqual([
      { page: "p.md", line: 5, language: "ts", code: "const a = 1;" },
      { page: "p.md", line: 9, language: "tsx", code: "<a />", fragment: "shows an error" },
    ]);
  });
});

describe("checkSnippets", () => {
  it("reports what does not work", async () => {
    const found = await checkExamples({
      "an export that does not exist": 'import { configSecret } from "@checkstack/common";',
      "a package that does not exist": 'import { a } from "@checkstack/system-common";',
      "a helper nobody exports, without an import": "const x = defineWidgetThing({});",
      "an old call signature": 'env.getExtensionPoint(createExtensionPoint<{ register(d: { id: string }): void }>({ plugin: pluginMetadata, id: "x" })).register({ id: "a" }, pluginMetadata);',
      "a missing required member": 'defineCapabilities({ plugin: pluginMetadata, capabilities: { a: { title: "A" } } });',
      "a quoted signature that is out of date": "function defineCapabilities(plugin: string, definitions: string[]): void;",
      "a quoted interface that is out of date": "interface ConnectionTestOutcome { success: boolean }",
      "code that does not parse": "const a = ;",
    });
    expect(Object.keys(found).filter((what) => found[what] === 0)).toEqual([]);
  }, TIMEOUT_MS);

  it("accepts what an example may leave out", async () => {
    const found = await checkExamples({
      "names of the reader": "const items = await myService.list({ limit: 5 });",
      "members of an object": 'id: "widget",\nlabel: "Widget",',
      "a method on its own": "async send({ contact }) {\n  return { ok: true, to: contact };\n},",
      "left out members that a comment names": 'defineResource({\n  plugin: pluginMetadata,\n  id: "item",\n  // ... labels and levels\n});',
      "a quote that leaves members out": "interface ConnectionTestOutcome { ok: boolean }",
    });
    expect(Object.keys(found).filter((what) => found[what] > 0)).toEqual([]);
  }, TIMEOUT_MS);

  it("resolves an import from the reader's package to the block that exports it", async () => {
    const source = [
      "```ts",
      "export const limits = { items: 5 };",
      "```",
      "```ts",
      'import { limits } from "@acme/widget-common";',
      "const wrong: string = limits.items;",
      "```",
    ].join("\n");
    const { errors } = await checkSnippets({ root, snippets: extractSnippets({ page: "p.md", source }) });
    expect(errors.map(({ line }) => line)).toEqual([6]);
  }, TIMEOUT_MS);
});
