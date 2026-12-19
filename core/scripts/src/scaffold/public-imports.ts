import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { z } from "zod";

/**
 * Audit that a plugin imports ONLY the public surface of the platform: every
 * `@checkstack/*` specifier names a package the plugin declares, that package
 * is published (not `private`), and every imported name exists in the
 * package's export snapshot (`exports-snapshot.json`, the checked-in list of
 * what each entry point exports). A scaffolded plugin must pass it, because a
 * third-party author has exactly that surface and nothing else.
 */

export interface PublicImportFinding {
  /** The file, relative to the audited package. */
  file: string;
  specifier: string;
  message: string;
}

/** One import or re-export of a module: the specifier and the names it takes. */
export interface ModuleImport {
  specifier: string;
  /** Named bindings (`import { a, b as c }` gives `a`, `b`). Empty for a default, namespace or side-effect import. */
  names: string[];
}

const exportsSnapshotSchema = z.object({
  package: z.string(),
  hasExportsMap: z.boolean(),
  entryPoints: z.record(z.string(), z.record(z.string(), z.string())),
});

const packageJsonSchema = z.looseObject({
  name: z.string().optional(),
  main: z.string().optional(),
  exports: z.unknown().optional(),
  private: z.boolean().optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
});

/** Every import and `export ... from` of one source file. */
export function collectImports({
  fileName,
  source,
}: {
  fileName: string;
  source: string;
}): ModuleImport[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: ModuleImport[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const bindings = node.importClause?.namedBindings;
      found.push({
        specifier: node.moduleSpecifier.text,
        names:
          bindings && ts.isNamedImports(bindings)
            ? bindings.elements.map((element) =>
                (element.propertyName ?? element.name).text,
              )
            : [],
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      found.push({
        specifier: node.moduleSpecifier.text,
        names:
          node.exportClause && ts.isNamedExports(node.exportClause)
            ? node.exportClause.elements.map((element) =>
                (element.propertyName ?? element.name).text,
              )
            : [],
      });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      found.push({ specifier: node.arguments[0].text, names: [] });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** `@checkstack/common/foo` -> `{ name: "@checkstack/common", entry: "./foo" }`. */
export function splitSpecifier({
  specifier,
}: {
  specifier: string;
}): { name: string; entry: string } {
  const [scope, pkg, ...rest] = specifier.split("/");
  const name = specifier.startsWith("@") ? `${scope}/${pkg}` : scope!;
  const subpath = specifier.startsWith("@") ? rest : [pkg, ...rest].filter(Boolean);
  return { name, entry: subpath.length === 0 ? "." : `./${subpath.join("/")}` };
}

const SOURCE_FILE = /\.(?:ts|tsx|mts)$/;
const RESOLVE_SUFFIXES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/** Every `"./..."` string in an `exports` map, whatever its nesting (conditions, subpaths). */
function exportTargets({ value }: { value: unknown }): string[] {
  if (typeof value === "string") return value.startsWith("./") ? [value] : [];
  if (typeof value === "object" && value !== null) {
    return Object.values(value).flatMap((entry) => exportTargets({ value: entry }));
  }
  return [];
}

/**
 * The files a package SHIPS: reachable from its entry points (`exports`,
 * `main`) through relative imports. Everything else (tests, the e2e and
 * Playwright setup, the build config, fixtures) is development-only, so it may
 * import a devDependency; a shipped file may only import what the package
 * declares as a runtime dependency.
 */
function shippedFilesOf({
  packageDir,
  manifest,
  files,
}: {
  packageDir: string;
  manifest: z.infer<typeof packageJsonSchema>;
  files: readonly string[];
}): Set<string> {
  const known = new Set(files);
  const resolve = ({ from, specifier }: { from: string; specifier: string }) => {
    const base = path.resolve(path.dirname(from), specifier);
    return RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`).find((candidate) =>
      known.has(candidate),
    );
  };
  const queue = [
    ...exportTargets({ value: manifest.exports }),
    ...(manifest.main ? [manifest.main] : []),
  ]
    .map((target) => path.resolve(packageDir, target))
    .filter((target) => known.has(target));
  const shipped = new Set<string>();
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (shipped.has(file)) continue;
    shipped.add(file);
    for (const { specifier } of collectImports({
      fileName: file,
      source: fs.readFileSync(file, "utf8"),
    })) {
      if (!specifier.startsWith(".")) continue;
      const target = resolve({ from: file, specifier });
      if (target) queue.push(target);
    }
  }
  return shipped;
}

function sourceFilesOf({ dir }: { dir: string }): string[] {
  const files: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts")) {
        files.push(full);
      }
    }
  };
  walk(dir);
  return files;
}

/**
 * Audit one plugin package's imports of `@checkstack/*`.
 *
 * @param packageDir the scaffolded package.
 * @param workspace `name -> absolute package dir` of the platform's packages
 *   (the repo's workspace packages), where the snapshots live.
 */
export function auditPublicImports({
  packageDir,
  workspace,
}: {
  packageDir: string;
  workspace: ReadonlyMap<string, string>;
}): PublicImportFinding[] {
  const manifest = packageJsonSchema.parse(
    JSON.parse(fs.readFileSync(path.join(packageDir, "package.json"), "utf8")),
  );
  const runtime = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ]);
  const withDev = new Set([
    ...runtime,
    ...Object.keys(manifest.devDependencies ?? {}),
  ]);

  const findings: PublicImportFinding[] = [];
  const snapshots = new Map<string, z.infer<typeof exportsSnapshotSchema> | null>();
  const snapshotOf = ({ name }: { name: string }) => {
    if (!snapshots.has(name)) {
      const dir = workspace.get(name);
      const file = dir ? path.join(dir, "exports-snapshot.json") : undefined;
      snapshots.set(
        name,
        file && fs.existsSync(file)
          ? exportsSnapshotSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")))
          : null,
      );
    }
    return snapshots.get(name) ?? null;
  };

  const allFiles = sourceFilesOf({ dir: packageDir });
  const shipped = shippedFilesOf({ packageDir, manifest, files: allFiles });
  for (const file of allFiles) {
    const relative = path.relative(packageDir, file);
    const declared = shipped.has(file) ? runtime : withDev;
    const imports = collectImports({
      fileName: file,
      source: fs.readFileSync(file, "utf8"),
    });
    for (const { specifier, names } of imports) {
      if (!specifier.startsWith("@checkstack/")) continue;
      const report = (message: string): void => {
        findings.push({ file: relative, specifier, message });
      };
      const { name, entry } = splitSpecifier({ specifier });
      if (!declared.has(name)) {
        report(
          `${name} is not in ${declared === withDev ? "dependencies, devDependencies or peerDependencies" : "dependencies or peerDependencies"} of package.json${declared === runtime ? " (the file is shipped: a devDependency is not installed with the plugin)" : ""}`,
        );
        continue;
      }
      const dir = workspace.get(name);
      if (!dir) {
        report(`${name} is not a package of this platform`);
        continue;
      }
      const platformPackage = packageJsonSchema.parse(
        JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")),
      );
      if (platformPackage.private === true) {
        report(`${name} is private: it is not published, so a plugin cannot depend on it`);
        continue;
      }
      const snapshot = snapshotOf({ name });
      if (!snapshot) {
        report(`${name} has no exports-snapshot.json: its public surface is not pinned`);
        continue;
      }
      const exported = snapshot.entryPoints[entry];
      if (!exported) {
        report(
          `${name} has no public entry point '${entry}' (entry points: ${Object.keys(snapshot.entryPoints).join(", ")})`,
        );
        continue;
      }
      const missing = names.filter((imported) => !(imported in exported));
      if (missing.length > 0) {
        report(
          `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not exported by ${specifier}`,
        );
      }
    }
  }
  return findings;
}
