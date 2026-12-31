import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * Guard: the code in the docs that uses `@checkstack/sdk` compiles against it.
 *
 * The SDK page once taught an authentication header the platform does not know,
 * client methods that do not exist and a script context that is undefined at run
 * time. People who write scripts and API clients copy these blocks.
 */
const ROOT = path.join(import.meta.dir, "..");
const DOCS = path.join(ROOT, "docs/src/content/docs");

interface DocBlock {
  file: string;
  line: number;
  code: string;
}

function sdkBlocks(): DocBlock[] {
  const blocks: DocBlock[] = [];
  for (const file of new Bun.Glob("**/*.{md,mdx}").scanSync({ cwd: DOCS })) {
    const text = readFileSync(path.join(DOCS, file), "utf8");
    for (const match of text.matchAll(/^```(?:ts|typescript)\n([\s\S]*?)^```/gm)) {
      const code = match[1] ?? "";
      if (!/from "@checkstack\/sdk/.test(code)) continue;
      blocks.push({ file, line: text.slice(0, match.index).split("\n").length + 1, code });
    }
  }
  return blocks;
}

function compile({ blocks }: { blocks: readonly DocBlock[] }): string[] {
  const sdk = path.join(ROOT, "core/sdk");
  const virtual = new Map<string, string>([
    [
      // What the script runner puts on `globalThis`.
      path.join(sdk, "__docs-context.d.ts"),
      `declare const context: import("@checkstack/sdk/healthcheck").HealthCheckScriptContext;`,
    ],
  ]);
  const byFile = new Map<string, DocBlock>();
  for (const [index, block] of blocks.entries()) {
    const file = path.join(sdk, `__docs-${index}.ts`);
    virtual.set(file, block.code);
    byFile.set(file, block);
  }
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts"],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    types: ["bun"],
    typeRoots: [path.join(ROOT, "node_modules/@types")],
    paths: {
      "@checkstack/sdk": [path.join(sdk, "generated/index.d.ts")],
      "@checkstack/sdk/*": [path.join(sdk, "generated/*.d.ts")],
    },
  };
  const base = ts.createCompilerHost(options, true);
  const program = ts.createProgram({
    rootNames: [...virtual.keys()],
    options,
    host: {
      ...base,
      fileExists: (file) => virtual.has(file) || base.fileExists(file),
      readFile: (file) => virtual.get(file) ?? base.readFile(file),
      getSourceFile: (file, version, ...rest) => {
        const text = virtual.get(file);
        return text === undefined
          ? base.getSourceFile(file, version, ...rest)
          : ts.createSourceFile(file, text, version, true);
      },
    },
  });
  return [...byFile].flatMap(([file, block]) => {
    const source = program.getSourceFile(file);
    if (!source) throw new Error(`${block.file}:${block.line} was not compiled`);
    return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)].map(
      (diagnostic) => {
        const at = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line;
        return `${block.file}:${block.line + at} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`;
      },
    );
  });
}

describe("the SDK code in the docs", () => {
  it("compiles against the SDK", () => {
    const blocks = sdkBlocks();
    expect(blocks.length).toBeGreaterThan(5);
    expect(compile({ blocks })).toEqual([]);
  }, 60_000);

  it("fails for a client method that does not exist", () => {
    const code = `import { createCheckstackClient } from "@checkstack/sdk";\nawait createCheckstackClient({ baseUrl: "" }).incident.list({});\n`;
    expect(compile({ blocks: [{ file: "x.md", line: 1, code }] })).toEqual([
      expect.stringContaining("x.md:2 Property 'list' does not exist"),
    ]);
  }, 60_000);
});
