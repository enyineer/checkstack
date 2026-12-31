import { builtinModules } from "node:module";
import path from "node:path";
import ts from "typescript";

/**
 * Finds bare imports a workspace package uses but never declares in its own
 * package.json. Such an import only resolves because the install happens to
 * hoist or link the package somewhere reachable: a clean CI install (or any
 * change to the lockfile) can drop it and break typecheck, tests or the
 * published package. Runtime, type-only and dynamic imports all count.
 */

const BUILTINS = new Set(builtinModules);

export interface PackageManifest {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

export interface SourceFile {
  path: string;
  source: string;
}

export interface UndeclaredImport {
  file: string;
  specifier: string;
  packageName: string;
}

/** The package a bare specifier names, or undefined for a non-package one. */
export function packageNameOf({ specifier }: { specifier: string }): string | undefined {
  if (specifier.startsWith(".") || specifier.startsWith("/")) return undefined;
  // Runtime-provided modules and bundler virtual modules are not packages.
  if (/^(node|bun|virtual):/.test(specifier) || specifier === "bun") return undefined;
  // Path aliases (`@/…`, `~/…`) are resolved by tsconfig, not by node_modules.
  if (specifier.startsWith("@/") || specifier.startsWith("~")) return undefined;
  const name = specifier.startsWith("@")
    ? specifier.split("/").slice(0, 2).join("/")
    : specifier.split("/")[0]!;
  if (BUILTINS.has(name)) return undefined;
  // A scoped name needs both parts; anything else is not a package specifier.
  if (specifier.startsWith("@") && !name.includes("/")) return undefined;
  return name;
}

/** Every module specifier a file imports, exports from, requires or loads. */
export function importSpecifiersOf({ source }: { source: string }): string[] {
  // preProcessFile is TypeScript's own import scanner: it understands type-only
  // imports, `import()` and `require()`, and skips strings and template
  // literals that merely contain the text `from "…"`.
  const info = ts.preProcessFile(source, true, true);
  return info.importedFiles.map((file) => file.fileName);
}

export function findUndeclaredImports({
  manifest,
  files,
}: {
  manifest: PackageManifest;
  files: SourceFile[];
}): UndeclaredImport[] {
  const declared = new Set([
    manifest.name,
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  const found: UndeclaredImport[] = [];
  for (const file of files) {
    for (const specifier of importSpecifiersOf({ source: file.source })) {
      const packageName = packageNameOf({ specifier });
      if (packageName === undefined) continue;
      if (declared.has(packageName)) continue;
      // `@types/foo` covers a type-only import of `foo`.
      if (declared.has(`@types/${packageName.replace(/^@/, "").replace("/", "__")}`)) continue;
      found.push({ file: file.path, specifier, packageName });
    }
  }
  return found;
}

export function formatUndeclaredImports({
  byPackage,
}: {
  byPackage: { packageDir: string; imports: UndeclaredImport[] }[];
}): string {
  return byPackage
    .filter((entry) => entry.imports.length > 0)
    .map(({ packageDir, imports }) => {
      const names = [...new Set(imports.map((entry) => entry.packageName))].toSorted();
      const lines = names.map((name) => {
        const first = imports.find((entry) => entry.packageName === name)!;
        return `  - ${name} (e.g. ${first.file})`;
      });
      return `${packageDir}/package.json does not declare:\n${lines.join("\n")}`;
    })
    .join("\n");
}

/** True when `packageName` appears in `haystack` as a whole name (not a prefix of a longer one). */
function mentions({ haystack, packageName }: { haystack: string; packageName: string }): boolean {
  const escaped = packageName.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  return new RegExp(String.raw`${escaped}(?![\w-])`).test(haystack);
}

export interface UnusedWorkspaceDependency {
  packageName: string;
  section: "dependencies" | "devDependencies";
}

/**
 * Workspace (`@checkstack/*`) dependencies a package declares but never uses.
 * An unused one is a phantom edge: it widens the typecheck reference graph,
 * hides the real dependency direction, and (for a frontend or platform
 * package) can pull a more specific package into the wrong layer.
 *
 * A dependency counts as used when a source file imports it (by name, or
 * by a path into its folder), or when it is named by a non-source reference: a package.json script, a tsconfig, or a
 * tool config file. A package that ships a CLI `bin` is a toolchain dependency
 * and is exempt, as is a devDependency that mirrors a peerDependency. `referenceText` is the concatenated text of those.
 */
export function findUnusedWorkspaceDependencies({
  manifest,
  files,
  referenceText,
  cliProviders = new Set<string>(),
}: {
  manifest: PackageManifest & { scripts?: Record<string, string> };
  files: SourceFile[];
  referenceText: string;
  /** Workspace packages that ship a `bin`: toolchain packages linked into `.bin`, never imported. */
  cliProviders?: ReadonlySet<string>;
}): UnusedWorkspaceDependency[] {
  const imported = new Set<string>();
  for (const file of files) {
    for (const specifier of importSpecifiersOf({ source: file.source })) {
      const packageName = packageNameOf({ specifier });
      if (packageName !== undefined) imported.add(packageName);
      // A source read by path ("../../../foo-backend/src/x.ts") needs the
      // dependency too: the typecheck reference is generated from it.
      if (specifier.startsWith("../")) {
        const target = path.posix.join(path.posix.dirname(file.path), specifier);
        const folder = /^(?:core|plugins)\/([^/]+)\//.exec(target)?.[1];
        if (folder !== undefined) imported.add(`@checkstack/${folder}`);
      }
    }
  }
  const scripts = Object.values(manifest.scripts ?? {}).join("\n");
  const haystack = `${scripts}\n${referenceText}`;
  const unused: UnusedWorkspaceDependency[] = [];
  for (const section of ["dependencies", "devDependencies"] as const) {
    for (const packageName of Object.keys(manifest[section] ?? {})) {
      if (!packageName.startsWith("@checkstack/")) continue;
      if (imported.has(packageName)) continue;
      if (mentions({ haystack, packageName })) continue;
      if (cliProviders.has(packageName)) continue;
      // A devDependency mirroring a peerDependency is how the package gets
      // its own copy of the peer for local development and tests.
      if (section === "devDependencies" && manifest.peerDependencies?.[packageName] !== undefined) continue;
      unused.push({ packageName, section });
    }
  }
  return unused;
}
