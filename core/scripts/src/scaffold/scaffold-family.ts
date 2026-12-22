import fs from "node:fs";
import path from "node:path";
import {
  copyTemplate,
  prepareTemplateData,
  registerHelpers,
  scopedPackageName,
  type TemplateData,
} from "../utils/template";
import {
  familyBaseName,
  type FamilyPackageType,
  type PluginFamily,
} from "./families";
import { dependencyRange } from "./dependency-ranges";
import { resolveHostEngines } from "./host-engines";
import { rewriteWorkspaceVersions } from "./rewrite-workspace-versions";
import type { VersionResolver } from "./rewrite-workspace-versions";
import {
  packageIdentityOf,
  resolveTargetDir,
  TEMPLATES_DIR,
  type ScaffoldIo,
  type ScaffoldMode,
  type ScaffoldPluginResult,
} from "./scaffold-plugin";
import { spawnSync } from "node:child_process";

/** Directory holding every family's template tree: `<family id>/<package type>/...`. */
export const FAMILY_TEMPLATES_DIR = path.join(TEMPLATES_DIR, "families");

/** The files every family shares per package type (tsconfig, README, vite config). */
export const FAMILY_SHARED_TEMPLATES_DIR = path.join(
  FAMILY_TEMPLATES_DIR,
  "_shared",
);

const WORKSPACE = "workspace:*";

type DependencyMap = Record<string, string>;

/** A generated `package.json`: the dependency maps are typed, the rest is free-form JSON. */
export type FamilyPackageJson = {
  name: string;
  dependencies: DependencyMap;
  devDependencies: DependencyMap;
  checkstack: Record<string, unknown>;
  scripts: Record<string, string>;
} & Record<string, unknown>;

function sorted(map: DependencyMap): DependencyMap {
  return Object.fromEntries(
    Object.entries(map).toSorted(([a], [b]) => a.localeCompare(b)),
  );
}

/** Third-party packages at the versions the platform itself uses. */
function rangeMap(names: readonly string[]): DependencyMap {
  return Object.fromEntries(names.map((name) => [name, dependencyRange({ name })]));
}

function workspaceMap(names: readonly string[]): DependencyMap {
  return Object.fromEntries(names.map((name) => [name, WORKSPACE]));
}

/** The package type a family package name belongs to, e.g. `acme-backend`. */
function packageName({
  data,
  type,
}: {
  data: TemplateData;
  type: FamilyPackageType;
}): string {
  return scopedPackageName({
    packageScope: data.packageScope,
    name: `${data.pluginBaseName}-${type}`,
  });
}

/**
 * The `package.json` of one package of a family, as an object. Built from the
 * registry (not hand-written per family) so what a package declares can never
 * drift from the host packages its family imports. `workspace:*` ranges are
 * kept for every `@checkstack/*` and sibling package: the monorepo resolves
 * them, a standalone scaffold rewrites them to concrete versions.
 */
export function buildFamilyPackageJson({
  data,
  family,
  type,
}: {
  data: TemplateData;
  family: PluginFamily;
  type: FamilyPackageType;
}): FamilyPackageJson {
  const own = family.dependencies[type];
  const hasCommon = family.packageTypes.includes("common");
  const commonSibling = packageName({ data, type: "common" });
  const siblings = family.packageTypes.filter((sibling) => sibling !== type);

  const checkstack: Record<string, unknown> = {
    type,
    pluginId: data.pluginBaseName,
    // A package of this repository ships with the host it runs on.
    ...(data.monorepo ? {} : { engines: data.hostEngines, apiVersion: data.apiVersion }),
  };
  // Dev dependencies doctor reads the host release from outside this repository.
  const hostPackage = (name: string) => (data.monorepo ? [] : [name]);
  // Every contract of this repository says whether plugin authors compile
  // against it; a third-party package has nobody to tell.
  if (type === "common" && data.monorepo) checkstack.publicApi = true;
  // The host serves the marked remotes of its own plugins to public pages.
  if (type === "frontend" && family.id === "status-widget" && data.monorepo) {
    checkstack.publicRemote = true;
  }
  if (type === "backend" && siblings.length > 0) {
    checkstack.bundle = siblings.map((sibling) =>
      packageName({ data, type: sibling }),
    );
  }

  const description =
    type === "backend"
      ? data.pluginDescription
      : `${data.pluginDescription} (${type} package)`;

  const base = {
    name: packageName({ data, type }),
    version: data.version,
    description,
    author: data.author,
    license: data.license,
    ...(data.repository ? { repository: data.repository } : {}),
    type: "module",
    main: type === "frontend" ? "src/index.tsx" : "src/index.ts",
    exports: {
      ".": {
        import: type === "frontend" ? "./src/index.tsx" : "./src/index.ts",
      },
    },
    checkstack,
  };

  const common = ["@checkstack/common"];
  const external: DependencyMap = {
    ...rangeMap(["zod"]),
    ...own?.external,
  };

  if (type === "common") {
    return {
      ...base,
      files: ["src", "!src/**/*.test.ts"],
      scripts: {
        pack: "checkstack-scripts plugin-pack",
        typecheck: "tsgo -b",
        lint: "bun run lint:code",
        "lint:code": "eslint . --max-warnings 0",
        test: "bun test",
      },
      dependencies: sorted({
        ...workspaceMap([...common, ...(own?.host ?? [])]),
        ...external,
      }),
      devDependencies: sorted({
        ...workspaceMap(["@checkstack/scripts", "@checkstack/tsconfig"]),
        ...rangeMap(["@types/bun", "typescript"]),
      }),
    };
  }

  if (type === "backend") {
    return {
      ...base,
      files: ["src", "drizzle", "!src/**/*.test.ts"],
      scripts: {
        dev: "checkstack-dev",
        pack: "checkstack-scripts plugin-pack",
        typecheck: "tsgo -b",
        lint: "bun run lint:code",
        "lint:code": "eslint . --max-warnings 0",
        // Reports that there is nothing to do until the plugin has a schema.
        generate: "checkstack-migrate-generate",
        test: "bun test",
      },
      dependencies: sorted({
        ...workspaceMap([
          "@checkstack/backend-api",
          ...(own?.host ?? []),
          // The shared half of the plugin already brings what both sides need.
          ...(hasCommon ? [commonSibling] : common),
        ]),
        ...external,
      }),
      devDependencies: sorted({
        ...workspaceMap([
          ...hostPackage("@checkstack/backend"),
          "@checkstack/dev-server",
          "@checkstack/drizzle-helper",
          "@checkstack/scripts",
          "@checkstack/test-utils-backend",
          "@checkstack/tsconfig",
        ]),
        ...rangeMap(["@types/bun", "drizzle-kit", "typescript"]),
      }),
    };
  }

  // What the host shares with every frontend; the UI kit and the frontend API
  // take their copy from the plugin. The app brings them to this repository's
  // own plugins.
  const shared = rangeMap(["react", "react-dom", "react-router", "@tanstack/react-query"]);
  return {
    ...base,
    files: ["src", "dist", "!src/**/*.test.ts", "!src/**/*.test.tsx"],
    scripts: {
      dev: "checkstack-dev",
      build: "vite build --configLoader runner",
      pack: "checkstack-scripts plugin-pack",
      typecheck: "tsgo -b",
      lint: "bun run lint:code",
      "lint:code": "eslint . --max-warnings 0",
      test: "bun test",
    },
    dependencies: sorted({
      ...workspaceMap([
        "@checkstack/frontend-api",
        ...common,
        ...(own?.host ?? []),
        ...(hasCommon ? [commonSibling] : []),
      ]),
      ...(data.monorepo ? {} : shared),
      ...external,
    }),
    ...(data.monorepo ? { peerDependencies: sorted(shared) } : {}),
    devDependencies: sorted({
      ...workspaceMap([
        "@checkstack/dev-server",
        ...hostPackage("@checkstack/frontend"),
        "@checkstack/scripts",
        "@checkstack/test-utils-frontend",
        "@checkstack/tsconfig",
      ]),
      ...rangeMap([
        "@module-federation/vite",
        "@types/bun",
        "@types/react",
        "@vitejs/plugin-react",
        "typescript",
        "vite",
      ]),
    }),
  };
}

function defaultRefreshReferences(): number {
  const result = spawnSync("bun", ["run", "typecheck:references:generate"], {
    stdio: "inherit",
  });
  return result.status ?? 0;
}

export interface ScaffoldFamilyOptions {
  mode: ScaffoldMode;
  family: PluginFamily;
  /** The name the author typed: `acme`, or already prefixed (`healthcheck-acme`). */
  name: string;
  description: string;
  /** npm scope without `@`; defaults to `checkstack` (the monorepo). */
  packageScope?: string;
  /** Required in `standalone` mode (rewrites every `workspace:*` range). */
  resolveVersion?: VersionResolver;
  io?: Partial<ScaffoldIo>;
}

export interface ScaffoldFamilyResult {
  /** The plugin id, which is also the stem of every package name. */
  baseName: string;
  results: ScaffoldPluginResult[];
  createdFiles: string[];
  /** Published package names, e.g. `@acme/healthcheck-ping-backend`. */
  packageNames: string[];
}

/**
 * Render a plugin FAMILY (see `families.ts`): per package type the shared files
 * (`templates/families/_shared/<type>`) and the family's own source
 * (`templates/families/<family id>/<type>`), plus a `package.json` built from
 * the registry. The same composition runs for `bun run create --family` and
 * `create-checkstack-plugin --family`.
 */
export async function scaffoldFamily({
  mode,
  family,
  name,
  description,
  packageScope = "checkstack",
  resolveVersion,
  io,
}: ScaffoldFamilyOptions): Promise<ScaffoldFamilyResult> {
  registerHelpers();
  if (mode.kind === "standalone" && !resolveVersion) {
    throw new Error(
      "scaffoldFamily in standalone mode requires a `resolveVersion` resolver to rewrite workspace ranges to concrete versions.",
    );
  }
  const resolvedIo: ScaffoldIo = {
    copyTemplate,
    refreshReferences: defaultRefreshReferences,
    log: (message) => console.log(message),
    warn: (message) => console.warn(message),
    ...io,
  };

  const baseName = familyBaseName({ family, name });
  const hostEngines = await resolveHostEngines({
    rootDir: mode.kind === "monorepo" ? mode.rootDir : undefined,
    resolveVersion,
  });

  const results: ScaffoldPluginResult[] = [];
  for (const type of family.packageTypes) {
    const templateData = prepareTemplateData({
      ...packageIdentityOf({ mode }),
      baseName,
      pluginType: type,
      description,
      packageScope,
      hostEngines,
      family,
    });
    const targetDir = resolveTargetDir({
      mode,
      pluginName: templateData.pluginName,
    });

    const createdFiles: string[] = [];
    for (const templateDir of [
      path.join(FAMILY_SHARED_TEMPLATES_DIR, type),
      // The plugin metadata lives in the backend when there is no common package.
      ...(type === "backend" && templateData.backendOnly
        ? [path.join(FAMILY_SHARED_TEMPLATES_DIR, "backend-only")]
        : []),
      path.join(FAMILY_TEMPLATES_DIR, family.id, type),
    ]) {
      if (!fs.existsSync(templateDir)) continue;
      createdFiles.push(
        ...resolvedIo.copyTemplate({
          templateDir,
          targetDir,
          data: templateData,
        }),
      );
    }

    const pkg = buildFamilyPackageJson({ data: templateData, family, type });
    const pkgPath = path.join(targetDir, "package.json");
    if (mode.kind === "standalone" && resolveVersion) {
      const { rewritten, unresolved } = await rewriteWorkspaceVersions({
        pkg,
        resolveVersion,
      });
      if (unresolved.length > 0) {
        throw new Error(
          `Could not resolve concrete versions for ${unresolved.length} workspace ` +
            `dependenc${unresolved.length === 1 ? "y" : "ies"}: ${unresolved.join(", ")}. ` +
            `A standalone scaffold must not emit 'workspace:*' ranges.`,
        );
      }
      if (rewritten) {
        resolvedIo.log(`Resolved workspace versions in ${path.basename(targetDir)}.`);
      }
    }
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, undefined, 2)}\n`);
    createdFiles.push(pkgPath);

    results.push({ targetDir, createdFiles, templateData });
  }

  return {
    baseName,
    results,
    createdFiles: results.flatMap((result) => result.createdFiles),
    packageNames: results.map((result) =>
      scopedPackageName({
        packageScope,
        name: result.templateData.pluginName,
      }),
    ),
  };
}
