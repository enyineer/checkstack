/**
 * Layering of a single-package plugin: its `src/` holds three parts that ship
 * to different places, so their imports must keep one direction.
 *
 * - `src/common` is a leaf shared by both sides: it imports neither.
 * - `src/backend` never imports `src/frontend` (browser code on the server).
 * - `src/frontend` never imports `src/backend` (it would bundle server code,
 *   database drivers included, into the browser remote).
 *
 * The three-package form gets this from the dependency graph; a single package
 * has no package boundary, so doctor checks the import graph instead.
 */
import fs from "node:fs";
import path from "node:path";
import type { PluginPart } from "@checkstack/common/host";
import type { ManifestFinding } from "./manifest";

/** The parts a part's modules may NOT import. */
const FORBIDDEN_IMPORTS: Readonly<Record<PluginPart, readonly PluginPart[]>> = {
  common: ["backend", "frontend"],
  backend: ["frontend"],
  frontend: ["backend"],
};

const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

export interface SourceFile {
  /** Path relative to the package root, with `/` separators. */
  path: string;
  source: string;
}

function partOf({
  file,
  dirs,
}: {
  file: string;
  dirs: Readonly<Record<PluginPart, string>>;
}): PluginPart | undefined {
  return (Object.keys(dirs) as PluginPart[]).find((part) =>
    file.startsWith(`${dirs[part]}/`),
  );
}

/**
 * Audit the imports of a single-package plugin's source files.
 *
 * @param dirs the directory of each part, relative to the package root
 *   (`src/common`, `src/backend`, `src/frontend` by convention).
 */
export function auditLayering({
  files,
  dirs,
}: {
  files: readonly SourceFile[];
  dirs: Readonly<Record<PluginPart, string>>;
}): ManifestFinding[] {
  const findings: ManifestFinding[] = [];
  for (const file of files) {
    const from = partOf({ file: file.path, dirs });
    if (!from) continue;
    for (const match of file.source.matchAll(IMPORT_SPECIFIER)) {
      const specifier = match[1]!;
      if (!specifier.startsWith(".")) continue;
      const target = path.posix.normalize(
        path.posix.join(path.posix.dirname(file.path), specifier),
      );
      const into = partOf({ file: `${target}/`, dirs });
      if (into && FORBIDDEN_IMPORTS[from].includes(into)) {
        findings.push({
          check: "layering",
          message: `${file.path} imports \`${specifier}\` from the ${into} part. The ${from} part must not import the ${into} part${
            from === "common"
              ? " (common is shared by both sides)"
              : into === "backend"
                ? " (it would bundle server code into the browser)"
                : " (browser code does not belong on the server)"
          }. Move what both need into src/common.`,
        });
      }
    }
  }
  return findings;
}

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx"]);

/** Every TypeScript source file under `dir/src` (tests included), package-relative. */
export function readSourceFiles({ dir }: { dir: string }): SourceFile[] {
  const files: SourceFile[] = [];
  const walk = (relative: string): void => {
    for (const entry of fs.readdirSync(path.join(dir, relative), {
      withFileTypes: true,
    })) {
      const child = `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") walk(child);
      } else if (
        SOURCE_EXTENSIONS.has(path.extname(entry.name)) &&
        !entry.name.endsWith(".d.ts")
      ) {
        files.push({
          path: child,
          source: fs.readFileSync(path.join(dir, child), "utf8"),
        });
      }
    }
  };
  if (fs.existsSync(path.join(dir, "src"))) walk("src");
  return files;
}
