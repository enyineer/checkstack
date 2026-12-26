import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guard: every command the docs and the scaffold templates tell a plugin author
 * to run exists, with the options they name.
 */
const ROOT = path.join(import.meta.dir, "..");

const read = (file: string): string => readFileSync(path.join(ROOT, file), "utf8");
const glob = (pattern: string): string[] => [...new Bun.Glob(pattern).scanSync({ cwd: ROOT })];

/** The scripts of every manifest a reader can be in, templates included. */
function knownScripts(): Set<string> {
  const manifests = [
    "package.json",
    "docs/package.json",
    ...glob("{core,plugins}/*/package.json"),
    ...glob("core/scripts/src/templates/**/package.json.hbs"),
  ];
  const names = new Set<string>();
  for (const manifest of manifests) {
    // A template is no JSON until it is rendered, so read the block as text.
    for (const block of read(manifest).matchAll(/"scripts": \{([\s\S]*?)\n {2}\}/g)) {
      for (const entry of (block[1] ?? "").matchAll(/^\s*"([^"]+)":/gm)) names.add(entry[1]!);
    }
  }
  return names;
}

/** What `<tool> --help` prints. */
function helpOf(args: readonly string[]): string {
  const result = Bun.spawnSync(["bun", ...args, "--help"], { cwd: ROOT, timeout: 60_000 });
  if (result.exitCode !== 0) throw new Error(`${args.join(" ")} --help failed`);
  return result.stdout.toString();
}

const SCRIPTS_CLI = "core/scripts/src/cli.ts";
const TOOLS: { name: string; command: RegExp; help: string[] }[] = [
  { name: "checkstack-dev", command: /\bcheckstack-dev\b/, help: ["core/dev-server/src/dev-server.ts"] },
  {
    name: "create-checkstack-plugin",
    command: /\b(?:bunx create-|bun create )checkstack-plugin(?:@latest)?\b/,
    help: ["core/create-checkstack-plugin/src/cli.ts"],
  },
  { name: "create", command: /\bbun run create\b/, help: ["core/scripts/src/commands/create.ts"] },
  ...(["doctor", "compat"] as const).map((name) => ({
    name,
    command: new RegExp(String.raw`(?:\bbun run|checkstack-scripts|@checkstack/scripts@latest) ${name}\b`),
    help: [SCRIPTS_CLI, name],
  })),
  {
    name: "plugin-pack",
    command: /(?:\bbun run pack\b|(?:checkstack-scripts|@checkstack\/scripts@latest) plugin-pack\b)/,
    help: [SCRIPTS_CLI, "plugin-pack"],
  },
];

/** The options that follow a command, up to the end of the code. */
function optionsAfter({ line, command }: { line: string; command: RegExp }): string[] {
  const match = command.exec(line);
  if (!match) return [];
  const rest = line.slice(match.index + match[0].length).split(/[`#|;]|&&/)[0] ?? "";
  return [...rest.matchAll(/(?<=\s)--[a-z][a-z-]*/g)].map((option) => option[0]);
}

const documents = [
  ...glob("docs/src/content/docs/**/*.{md,mdx}"),
  ...glob("{core,plugins}/*/README.md"),
  ...glob("core/scripts/src/templates/**/*.hbs"),
].filter((file) => !file.endsWith("package.json.hbs"));

describe("commands in the docs and templates", () => {
  it("reads the options of a command and nothing after it", () => {
    const command = /\bbun run create\b/;
    expect(optionsAfter({ line: "`bun run create x --kind node --yes` and `--other`", command })).toEqual([
      "--kind",
      "--yes",
    ]);
  });

  it("name scripts that exist", () => {
    const scripts = knownScripts();
    const unknown: string[] = [];
    for (const file of documents) {
      for (const [index, line] of read(file).split("\n").entries()) {
        for (const match of line.matchAll(/\bbun run (?:--(?:cwd|filter) \S+ )?([\w:.@/-]+)/g)) {
          const name = match[1]!;
          if (scripts.has(name) || existsSync(path.join(ROOT, name))) continue;
          unknown.push(`${file}:${index + 1} bun run ${name}`);
        }
      }
    }
    expect(unknown).toEqual([]);
  });

  it("name commands checkstack-scripts has", () => {
    const help = helpOf([SCRIPTS_CLI]);
    const commands = new Set([...help.matchAll(/^ {2}([a-z-]+)\s+- /gm)].map((match) => match[1]));
    expect(commands.size).toBeGreaterThan(3);
    const unknown: string[] = [];
    for (const file of documents) {
      for (const [index, line] of read(file).split("\n").entries()) {
        for (const match of line.matchAll(/\b(?:bunx @checkstack\/scripts(?:@latest)?|`?checkstack-scripts) ([a-z][a-z-]*)/g)) {
          if (!commands.has(match[1]!)) unknown.push(`${file}:${index + 1} ${match[1]}`);
        }
      }
    }
    expect(unknown).toEqual([]);
  }, 60_000);

  it("name options their tool has", () => {
    const unknown: string[] = [];
    for (const tool of TOOLS) {
      const help = helpOf(tool.help);
      for (const file of documents) {
        for (const [index, line] of read(file).split("\n").entries()) {
          for (const option of optionsAfter({ line, command: tool.command })) {
            if (option !== "--" && !help.includes(option)) {
              unknown.push(`${file}:${index + 1} ${tool.name} ${option}`);
            }
          }
        }
      }
    }
    expect(unknown).toEqual([]);
  }, 120_000);
});
