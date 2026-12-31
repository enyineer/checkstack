import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * The names the developer guide puts in `code` in its TEXT exist. The code
 * blocks are typechecked by `docs-snippets.test.ts`; a table or a sentence is
 * not, and a renamed function stayed there unnoticed. A name counts when the
 * repository has it, or when a code block of the same page has it (the reader's
 * own code). The same holds for a repository path.
 */
const root = path.resolve(import.meta.dir, "..");
const GUIDE = path.join(root, "docs/src/content/docs/developer-guide");

/** Names of other products, and of code the reader writes that no block shows. */
const FOREIGN: Record<string, string> = {
  extendLock: "a method of BullMQ",
  pgSchema: "a function of Drizzle that plugins must not use",
  parseAsync: "a method of zod",
  runAsNonRoot: "a Kubernetes security context field",
  runAsUser: "a Kubernetes security context field",
  createApp: "a function of Backstage",
  attachTo: "a field of a Backstage extension",
  allowScaffolderActions: "a setting of the Backstage plugin",
  tokenEncryptionSecret: "a setting of the Backstage plugin",
  GITHUB_TOKEN_PUBLIC: "a variable the reader names",
  GITHUB_TOKEN_GHE: "a variable the reader names",
  GITHUB_TOKEN_: "the prefix of variables the reader names",
  GITHUB_TOKEN_HOST: "a variable the reader names",
  ENV_NAME: "a variable the reader names",
  someId: "an example of a rejected test query",
  CreateSchema: "the reader's own schema",
  thePoint: "the reader's own extension point",
  CreateWidgetItemDialog: "a file of a scaffolded plugin (`Create{{pluginNamePascal}}ItemDialog.tsx.hbs`)",
};

/** Placeholder stems: `fooRoutes`, `ItemApi`, `myfeatureRoutes`, `yourPluginRoutes`. */
const PLACEHOLDER = /^(foo|bar|item|my|your|their|other|widget|feed|createFeed|deleteFeed|createItem)|^(list|update|create|delete|get)X$|^(Foo|Item|My)[A-Z]/;

const isCodeName = (word: string): boolean => /[a-z][A-Z]|[A-Z]_[A-Z]/.test(word);

export function proseNames({ text }: { text: string }): {
  names: { name: string; line: number }[];
  paths: { name: string; line: number }[];
  blocks: string;
} {
  let blocks = "";
  // Blank the blocks but keep their lines, so a report names the right line.
  const prose = text.replaceAll(/^( *)(`{3,})[\s\S]*?^\1\2/gm, (block) => {
    blocks += `${block}\n`;
    return block.replaceAll(/[^\n]/g, "");
  });
  const lineOf = (index: number): number => prose.slice(0, index).split("\n").length;
  const names = [...prose.matchAll(/`([^`\n]+)`/g)].flatMap((span) =>
    // `<artifactName>` stands for a value, `*ClassName` for a group of names.
    (span[1]!.replaceAll(/<[^>]*>|\*\w+/g, " ").match(/[A-Za-z_]\w{4,}/g) ?? [])
      .filter((word) => isCodeName(word))
      .map((name) => ({ name, line: lineOf(span.index) })),
  );
  const paths = [
    ...prose.matchAll(/(?:`|blob\/main\/)((?:core|plugins|scripts|docs|\.github)\/[\w./@-]+\.\w+)/g),
  ].map((found) => ({ name: found[1]!, line: lineOf(found.index) }));
  return { names, paths, blocks };
}

function repositoryNames(): Set<string> {
  const files = Bun.spawnSync(["git", "ls-files"], { cwd: root }).stdout.toString().split("\n");
  const names = new Set<string>();
  for (const file of files) {
    if (!/\.(tsx?|mjs|json|ya?ml|sh|hbs|css|toml|sql)$|Dockerfile|\.env/.test(file)) continue;
    // The docs themselves, what is generated from them, and history prove nothing.
    if (/^docs\/src|docs-index\.ts$|CHANGELOG|docs-prose-names/.test(file)) continue;
    const absolute = path.join(root, file);
    if (!existsSync(absolute)) continue;
    for (const word of readFileSync(absolute, "utf8").match(/[A-Za-z_]\w*/g) ?? []) {
      names.add(word);
      // Read as `CHECKSTACK_IT_<NAME>`, which the page writes once.
      if (word.startsWith("CHECKSTACK_IT_")) names.add(word.slice("CHECKSTACK_IT_".length));
    }
  }
  return names;
}

describe("names in the text of the developer guide", () => {
  it("reads names and paths outside code blocks only", () => {
    const text = "Use `goneHelper({ a })` in `core/gone/src/x.ts`.\n\n```ts\nblockName();\n```\n";
    const found = proseNames({ text });
    expect(found.names).toEqual([{ name: "goneHelper", line: 1 }]);
    expect(found.paths).toEqual([{ name: "core/gone/src/x.ts", line: 1 }]);
    expect(found.blocks).toContain("blockName");
  });

  it("exist in the repository or on the page", () => {
    const known = repositoryNames();
    const unknown: string[] = [];
    for (const file of [...new Glob("**/*.{md,mdx}").scanSync(GUIDE)].toSorted()) {
      // Synced from another repository; the other page names what 0.x had.
      if (file.startsWith("integrations/backstage-plugin/")) continue;
      if (file === "reference/api-changes-1-0.md") continue;
      const { names, paths, blocks } = proseNames({ text: readFileSync(path.join(GUIDE, file), "utf8") });
      const onPage = new Set(blocks.match(/[A-Za-z_]\w*/g) ?? []);
      for (const { name, line } of names) {
        if (known.has(name) || onPage.has(name) || name in FOREIGN || PLACEHOLDER.test(name)) continue;
        unknown.push(`${file}:${line}: ${name}`);
      }
      for (const { name, line } of paths) {
        // The workflow of the reader's own repository.
        if (name === ".github/workflows/ci.yml") continue;
        if (!existsSync(path.join(root, name))) unknown.push(`${file}:${line}: ${name}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
