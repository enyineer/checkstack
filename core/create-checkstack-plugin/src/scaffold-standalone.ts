import fs from "node:fs";
import path from "node:path";
import {
  familyBaseName,
  getFamily,
  rewriteWorkspaceVersions,
  scaffoldFamily,
  scaffoldPluginSet,
  scaffoldSinglePackage,
  scaffoldStandaloneRoot,
  FULL_PLUGIN_TYPES,
  type FamilyId,
  type PackageType,
  type PluginLayout,
  type PluginOwnership,
  type VersionResolver,
  type ScaffoldIo,
} from "@checkstack/scripts/scaffold";

/**
 * Compose the full standalone plugin workspace: the root workspace files
 * plus the plugin under `packages/` - ONE package by default (`layout:
 * "single"`), or the `common` + `backend` + `frontend` trio.
 *
 * This is the monorepo-decoupled orchestration the `create-checkstack-plugin`
 * CLI runs (the CLI itself only adds prompts + `git init` on top). It is a
 * thin composition over the `@checkstack/scripts` engine seams so it can be
 * unit-tested against a tmpdir with an injected resolver and IO.
 */

/** The three package types the three-package layout emits, in dependency order. */
export const STANDALONE_PLUGIN_TYPES = FULL_PLUGIN_TYPES;

export type StandalonePluginType = (typeof STANDALONE_PLUGIN_TYPES)[number];

/**
 * The package types the three-package layout emits, in dependency order:
 * common, backend and frontend, plus the `backend-api` contract package when
 * asked for.
 */
export function standalonePluginTypes({
  withBackendApi,
}: {
  withBackendApi: boolean;
}): PackageType[] {
  return withBackendApi
    ? ["common", "backend-api", "backend", "frontend"]
    : [...STANDALONE_PLUGIN_TYPES];
}

export interface ScaffoldStandaloneWorkspaceOptions {
  /** Repo root directory to create (the workspace root). */
  rootDir: string;
  /** Bare base name, e.g. `widget`. */
  baseName: string;
  description: string;
  /** npm scope without `@` (e.g. `acme`); empty string for unscoped. */
  packageScope: string;
  /** Who the plugin belongs to: the author, license and repository it declares. */
  ownership: PluginOwnership;
  /**
   * `single` (the default of `create-checkstack-plugin`): ONE package with
   * `src/{common,backend,frontend}`. `packages`: the common/backend/frontend
   * trio.
   */
  layout: PluginLayout;
  /**
   * Also scaffold the `<name>-backend-api` contract package (three-package
   * layout only).
   */
  withBackendApi?: boolean;
  /**
   * Start from a plugin family: `baseName` is the name the author typed and
   * the family's prefix is added (`acme` becomes `healthcheck-acme`). The
   * family decides the packages (`layout` and `withBackendApi` are ignored).
   */
  family?: FamilyId;
  /**
   * Resolves concrete versions for the rendered `workspace:*` ranges.
   * `@checkstack/*` deps resolve from the registry; local trio siblings are
   * kept as `workspace:*` by the resolver.
   */
  resolveVersion: VersionResolver;
  io?: Partial<ScaffoldIo>;
}

export interface ScaffoldStandaloneWorkspaceResult {
  rootDir: string;
  packagesDir: string;
  /** Absolute paths of every file written (root + trio). */
  createdFiles: string[];
}

/**
 * Build the set of local sibling package names (scope-aware) so the version
 * resolver knows which `workspace:*` ranges to leave untouched.
 */
export function localSiblingNames({
  baseName,
  packageScope,
  layout,
  withBackendApi = false,
  family,
}: {
  baseName: string;
  packageScope: string;
  layout: PluginLayout;
  withBackendApi?: boolean;
  family?: FamilyId;
}): Set<string> {
  const prefix = packageScope ? `@${packageScope}/` : "";
  if (family !== undefined) {
    const definition = getFamily({ id: family });
    const base = familyBaseName({ family: definition, name: baseName });
    return new Set(
      definition.packageTypes.map((type) => `${prefix}${base}-${type}`),
    );
  }
  if (layout === "single") return new Set([`${prefix}${baseName}`]);
  return new Set(
    standalonePluginTypes({ withBackendApi }).map(
      (type) => `${prefix}${baseName}-${type}`,
    ),
  );
}

/**
 * The root template names its `@checkstack/*` tooling (the eslint plugin) as
 * `workspace:*`, like every package template, so the range always comes from
 * the registry the plugin is scaffolded against instead of a hand-pinned
 * major that drifts. Throws when a range cannot be resolved: a standalone
 * workspace must never ship `workspace:*`.
 */
async function resolveRootVersions({
  rootDir,
  resolveVersion,
}: {
  rootDir: string;
  resolveVersion: VersionResolver;
}): Promise<void> {
  const pkgJsonPath = path.join(rootDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as Record<
    string,
    unknown
  >;
  const { rewritten, unresolved } = await rewriteWorkspaceVersions({
    pkg,
    resolveVersion,
  });
  if (unresolved.length > 0) {
    throw new Error(
      `Could not resolve concrete versions for the workspace root: ${unresolved.join(", ")}.`,
    );
  }
  if (rewritten) {
    fs.writeFileSync(pkgJsonPath, `${JSON.stringify(pkg, undefined, 2)}\n`);
  }
}

export async function scaffoldStandaloneWorkspace({
  rootDir,
  baseName,
  description,
  packageScope,
  ownership,
  layout,
  withBackendApi = false,
  family: familyId,
  resolveVersion,
  io,
}: ScaffoldStandaloneWorkspaceOptions): Promise<ScaffoldStandaloneWorkspaceResult> {
  const createdFiles: string[] = [];
  const family = familyId === undefined ? undefined : getFamily({ id: familyId });
  // A family's plugin id carries its prefix: the root files and the packages agree on it.
  const pluginBaseName = family
    ? familyBaseName({ family, name: baseName })
    : baseName;

  const root = scaffoldStandaloneRoot({
    rootDir,
    baseName: pluginBaseName,
    description,
    packageScope,
    ownership,
    layout: family ? "packages" : layout,
    withBackendApi: family ? false : withBackendApi,
    family,
    io,
  });
  createdFiles.push(...root.createdFiles);
  await resolveRootVersions({ rootDir, resolveVersion });

  const packagesDir = path.join(rootDir, "packages");

  if (family) {
    const scaffolded = await scaffoldFamily({
      mode: { kind: "standalone", targetDir: packagesDir, ownership },
      family,
      name: pluginBaseName,
      description,
      packageScope,
      resolveVersion,
      io,
    });
    createdFiles.push(...scaffolded.createdFiles);
    return { rootDir, packagesDir, createdFiles };
  }

  if (withBackendApi && layout === "single") {
    throw new Error(
      "A backend-api contract package needs the three-package layout; use layout 'packages'.",
    );
  }
  const mode = { kind: "standalone", targetDir: packagesDir, ownership } as const;
  const scaffolded =
    layout === "single"
      ? await scaffoldSinglePackage({
          mode,
          baseName,
          description,
          packageScope,
          resolveVersion,
          io,
        })
      : await scaffoldPluginSet({
          mode,
          baseName,
          description,
          types: standalonePluginTypes({ withBackendApi }),
          packageScope,
          resolveVersion,
          io,
        });
  createdFiles.push(...scaffolded.createdFiles);

  return { rootDir, packagesDir, createdFiles };
}
