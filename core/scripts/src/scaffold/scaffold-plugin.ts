import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common/docs-links";
import {
  copyTemplate,
  prepareTemplateData,
  registerHelpers,
  type PluginLayout,
  type PluginOwnership,
  scopedPackageName,
  type TemplateData,
} from "../utils/template";
import { resolveHostEngines } from "./host-engines";
import type { PluginFamily } from "./families";
import {
  rewriteWorkspaceVersions,
  type VersionResolver,
} from "./rewrite-workspace-versions";

/**
 * Monorepo-decoupled scaffolding engine.
 *
 * The engine takes a {@link ScaffoldMode} plus a base name / description /
 * package type and renders the matching `templates/<type>` directory into a
 * target directory. It performs **no** `process.cwd()` reads of its own —
 * the caller supplies `rootDir` (monorepo) or `targetDir` (standalone), so
 * the same code runs both in-monorepo (`create`) and from a standalone
 * bootstrapper (`create-checkstack-plugin`, Phase 2).
 *
 * Mode-specific behavior:
 *   - `monorepo`: writes into `<rootDir>/<location>/<name>`, keeps the
 *     template's `workspace:*` ranges verbatim, and refreshes the root
 *     TypeScript project references afterwards.
 *   - `standalone`: writes into `<targetDir>/<name>` (or a caller-chosen
 *     layout) and rewrites every `workspace:*` range to a concrete version
 *     via the injected {@link VersionResolver}. No references refresh —
 *     standalone repos don't use the root references graph.
 */

const SCAFFOLD_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Directory holding the per-type template trees. */
export const TEMPLATES_DIR = path.resolve(SCAFFOLD_DIR, "..", "templates");

export type ScaffoldMode =
  | {
      kind: "monorepo";
      rootDir: string;
      /**
       * Directory (relative to `rootDir`) the package is written into:
       * `core` or `plugins` for real packages; tests use a throwaway
       * folder such as `plugins/_test-scaffolds`.
       */
      location: string;
      /** Set for another vendor's package that only lives here (a guard's fixture). */
      ownership?: PluginOwnership;
    }
  | {
      kind: "standalone";
      targetDir: string;
      /** Who the plugin belongs to (its `package.json` author and license). */
      ownership: PluginOwnership;
    };

/** The first version of a plugin scaffolded into its own repository. */
export const STANDALONE_VERSION = "0.1.0";

/** What a mode says about the generated packages' owner and version. */
export function packageIdentityOf({
  mode,
}: {
  mode: ScaffoldMode;
}): { ownership?: PluginOwnership; version?: string } {
  return mode.kind === "standalone"
    ? { ownership: mode.ownership, version: STANDALONE_VERSION }
    : mode.ownership
      ? { ownership: mode.ownership }
      : {};
}

/** IO seam so tests can inject fakes for fs/spawn/logging. */
export interface ScaffoldIo {
  /**
   * Render a template directory into a target directory. Defaults to the
   * real Handlebars-backed {@link copyTemplate}.
   */
  copyTemplate: typeof copyTemplate;
  /**
   * Refresh the monorepo's TypeScript project references. Only invoked in
   * `monorepo` mode. Returns the exit status (0 = success).
   */
  refreshReferences: () => number;
  log: (message: string) => void;
  warn: (message: string) => void;
}

export interface ScaffoldPluginOptions {
  mode: ScaffoldMode;
  /** e.g. "widget" — combined with the type to form "widget-backend". */
  baseName: string;
  description: string;
  pluginType: string;
  /**
   * Sibling package types (`common`, `backend-api`, `frontend`) the backend lists in
   * `checkstack.bundle`. Ignored by the other package types.
   */
  bundledTypes?: readonly string[];
  /**
   * npm scope (without `@`) for the generated package. Defaults to
   * `checkstack` (the monorepo scope, so the in-monorepo `create` path is
   * unchanged); pass `""` for an unscoped standalone package.
   */
  packageScope?: string;
  /**
   * Resolve a concrete version for an `@checkstack/*` `workspace:*` dep.
   * Required in `standalone` mode; ignored in `monorepo` mode (templates
   * keep their `workspace:*` ranges so the workspace resolves them).
   */
  resolveVersion?: VersionResolver;
  /**
   * The `checkstack.engines` range to emit. Resolved from the host version
   * when omitted (see {@link resolveHostEngines}); a caller that scaffolds
   * several packages resolves it once and passes it down.
   */
  hostEngines?: string;
  /** Override the IO seam (tests). Defaults to the real filesystem. */
  io?: Partial<ScaffoldIo>;
}

export interface ScaffoldPluginResult {
  /** The directory the package was written into. */
  targetDir: string;
  /** Absolute paths of every file written. */
  createdFiles: string[];
  templateData: TemplateData;
}

/** Default IO seam: real filesystem + a root references refresh via bun. */
function defaultIo(): ScaffoldIo {
  return {
    copyTemplate,
    refreshReferences: () => {
      const result = spawnSync(
        "bun",
        ["run", "typecheck:references:generate"],
        { stdio: "inherit" },
      );
      return result.status ?? 0;
    },
    log: (message) => {
      console.log(message);
    },
    warn: (message) => {
      console.warn(message);
    },
  };
}

/**
 * Resolve the on-disk target directory for a given mode + plugin name.
 *
 * `monorepo` mirrors the historical `create` layout
 * (`<rootDir>/<location>/<name>`); `standalone` writes `<targetDir>/<name>`.
 */
export function resolveTargetDir({
  mode,
  pluginName,
}: {
  mode: ScaffoldMode;
  pluginName: string;
}): string {
  return mode.kind === "monorepo"
    ? path.join(mode.rootDir, mode.location, pluginName)
    : path.join(mode.targetDir, pluginName);
}

/**
 * Read, rewrite, and write back the `workspace:*` ranges in a rendered
 * `package.json`. Throws (listing the offending names) if any
 * `workspace:` range cannot be resolved — never silently emits
 * `workspace:*`, which the runtime install-time validator rejects.
 */
async function rewriteRenderedPackageJson({
  targetDir,
  resolveVersion,
  io,
}: {
  targetDir: string;
  resolveVersion: VersionResolver;
  io: ScaffoldIo;
}): Promise<void> {
  const pkgJsonPath = path.join(targetDir, "package.json");
  if (!fs.existsSync(pkgJsonPath)) {
    io.warn(
      `No package.json found in ${targetDir}; skipped version rewriting.`,
    );
    return;
  }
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
      `Could not resolve concrete versions for ${unresolved.length} ` +
        `workspace dependenc${unresolved.length === 1 ? "y" : "ies"}: ` +
        `${unresolved.join(", ")}. ` +
        `A standalone scaffold must not emit 'workspace:*' ranges.`,
    );
  }
  if (rewritten) {
    fs.writeFileSync(pkgJsonPath, `${JSON.stringify(pkg, undefined, 2)}\n`);
    io.log(`Resolved workspace versions in ${path.basename(targetDir)}.`);
  }
}

/**
 * Render one plugin package type into the mode-appropriate target dir.
 *
 * Behavior-preserving for the in-monorepo `create` command: same target
 * layout, same `copyTemplate`, same references refresh. Standalone mode
 * additionally rewrites `workspace:*` ranges to concrete versions.
 */
export async function scaffoldPlugin({
  mode,
  baseName,
  description,
  pluginType,
  bundledTypes,
  packageScope = "checkstack",
  resolveVersion,
  hostEngines,
  io,
}: ScaffoldPluginOptions): Promise<ScaffoldPluginResult> {
  registerHelpers();

  const resolvedIo: ScaffoldIo = { ...defaultIo(), ...io };
  if (mode.kind === "standalone" && !resolveVersion) {
    throw new Error(
      "scaffoldPlugin in standalone mode requires a `resolveVersion` " +
        "resolver to rewrite workspace ranges to concrete versions.",
    );
  }

  const templateData = prepareTemplateData({
    ...packageIdentityOf({ mode }),
    baseName,
    pluginType,
    description,
    packageScope,
    bundledTypes: pluginType === "backend" ? bundledTypes : [],
    hostEngines:
      hostEngines ??
      (await resolveHostEngines({
        rootDir: mode.kind === "monorepo" ? mode.rootDir : undefined,
        resolveVersion,
      })),
  });

  const templateDir = path.join(TEMPLATES_DIR, pluginType);
  const targetDir = resolveTargetDir({
    mode,
    pluginName: templateData.pluginName,
  });

  const createdFiles = resolvedIo.copyTemplate({
    templateDir,
    targetDir,
    data: templateData,
  });

  if (mode.kind === "standalone") {
    if (!resolveVersion) {
      throw new Error(
        "scaffoldPlugin in standalone mode requires a `resolveVersion` " +
          "resolver to rewrite workspace ranges to concrete versions.",
      );
    }
    await rewriteRenderedPackageJson({
      targetDir,
      resolveVersion,
      io: resolvedIo,
    });
  }

  return { targetDir, createdFiles, templateData };
}

/** Package types a scaffold can emit, in dependency order. */
export const PACKAGE_TYPES = [
  "common",
  "backend-api",
  "backend",
  "frontend",
  "node",
  "react",
] as const;

export type PackageType = (typeof PACKAGE_TYPES)[number];

/** The layouts a full plugin can be scaffolded in. */
export const PLUGIN_LAYOUTS = ["single", "packages"] as const;

/** Directory holding the single-package plugin's own files (package.json, vite config, README). */
export const SINGLE_PACKAGE_TEMPLATE_DIR = path.join(TEMPLATES_DIR, "plugin");

/** The `full` plugin kind: contract + backend + frontend. */
export const FULL_PLUGIN_TYPES = ["common", "backend", "frontend"] as const;

export interface ScaffoldPluginSetOptions {
  mode: ScaffoldMode;
  baseName: string;
  description: string;
  /** Package types to emit; rendered in dependency order whatever the input order. */
  types: readonly PackageType[];
  packageScope?: string;
  resolveVersion?: VersionResolver;
  io?: Partial<ScaffoldIo>;
}

export interface ScaffoldPluginSetResult {
  results: ScaffoldPluginResult[];
  createdFiles: string[];
  /** Published package names, e.g. `@checkstack/widget-backend`. */
  packageNames: string[];
}

/**
 * Render a set of package types for one plugin. The single composition path
 * shared by the monorepo `create` command and the standalone
 * `create-checkstack-plugin` workspace scaffolder.
 *
 * The backend's `checkstack.bundle` lists only the siblings that are part of
 * this set or already exist next to it in the monorepo, so it never claims a
 * package that was not created.
 */
export async function scaffoldPluginSet({
  mode,
  baseName,
  description,
  types,
  packageScope = "checkstack",
  resolveVersion,
  io,
}: ScaffoldPluginSetOptions): Promise<ScaffoldPluginSetResult> {
  const ordered = PACKAGE_TYPES.filter((type) => types.includes(type));
  const hostEngines = await resolveHostEngines({
    rootDir: mode.kind === "monorepo" ? mode.rootDir : undefined,
    resolveVersion,
  });
  const bundledTypes = (["common", "backend-api", "frontend"] as const).filter(
    (sibling) =>
      ordered.includes(sibling) ||
      (mode.kind === "monorepo" && siblingExists({ mode, baseName, sibling })),
  );

  const results: ScaffoldPluginResult[] = [];
  for (const pluginType of ordered) {
    results.push(
      await scaffoldPlugin({
        mode,
        baseName,
        description,
        pluginType,
        bundledTypes,
        packageScope,
        resolveVersion,
        hostEngines,
        io,
      }),
    );
  }
  return {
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

export interface ScaffoldSinglePackageOptions {
  mode: ScaffoldMode;
  baseName: string;
  description: string;
  packageScope?: string;
  resolveVersion?: VersionResolver;
  io?: Partial<ScaffoldIo>;
}

/**
 * Render a whole plugin as ONE package (`checkstack.type: "plugin"`): the
 * package's own files from `templates/plugin`, plus the `common`, `backend` and
 * `frontend` templates' sources placed under `src/<part>` (the backend's
 * migrations under `drizzle/`). Reusing the three part templates keeps the
 * starter code single-sourced; only the imports between the parts differ (the
 * `{{commonImport}}` helper).
 */
export async function scaffoldSinglePackage({
  mode,
  baseName,
  description,
  packageScope = "checkstack",
  resolveVersion,
  io,
}: ScaffoldSinglePackageOptions): Promise<ScaffoldPluginResult> {
  registerHelpers();
  const resolvedIo: ScaffoldIo = { ...defaultIo(), ...io };
  if (mode.kind === "standalone" && !resolveVersion) {
    throw new Error(
      "scaffoldSinglePackage in standalone mode requires a `resolveVersion` " +
        "resolver to rewrite workspace ranges to concrete versions.",
    );
  }

  const templateData = prepareTemplateData({
    ...packageIdentityOf({ mode }),
    baseName,
    pluginType: "plugin",
    description,
    packageScope,
    layout: "single",
    hostEngines: await resolveHostEngines({
      rootDir: mode.kind === "monorepo" ? mode.rootDir : undefined,
      resolveVersion,
    }),
  });
  const targetDir = resolveTargetDir({
    mode,
    pluginName: templateData.pluginName,
  });

  const render = ({
    templateDir,
    into,
  }: {
    templateDir: string;
    into: string;
  }): string[] =>
    resolvedIo.copyTemplate({
      templateDir,
      targetDir: path.join(targetDir, into),
      data: templateData,
    });

  const renderFile = ({ file, into }: { file: string; into: string }): string[] =>
    resolvedIo.copyTemplate({
      templateDir: TEMPLATES_DIR,
      targetDir: path.join(targetDir, into),
      data: templateData,
      only: file,
    });

  const createdFiles = [
    ...render({ templateDir: SINGLE_PACKAGE_TEMPLATE_DIR, into: "" }),
    ...render({
      templateDir: path.join(TEMPLATES_DIR, "common", "src"),
      into: "src/common",
    }),
    ...render({
      templateDir: path.join(TEMPLATES_DIR, "backend", "src"),
      into: "src/backend",
    }),
    ...render({
      templateDir: path.join(TEMPLATES_DIR, "backend", "drizzle"),
      into: "drizzle",
    }),
    ...render({
      templateDir: path.join(TEMPLATES_DIR, "frontend", "src"),
      into: "src/frontend",
    }),
    // The DOM the frontend tests run in: `bun test` reads the bunfig of the
    // folder it runs in, which is this part's.
    ...renderFile({ file: path.join("frontend", "bunfig.toml.hbs"), into: "src/frontend" }),
  ];

  if (mode.kind === "standalone") {
    if (!resolveVersion) {
      throw new Error(
        "scaffoldSinglePackage in standalone mode requires a `resolveVersion` " +
          "resolver to rewrite workspace ranges to concrete versions.",
      );
    }
    await rewriteRenderedPackageJson({
      targetDir,
      resolveVersion,
      io: resolvedIo,
    });
  }

  return { targetDir, createdFiles, templateData };
}

function siblingExists({
  mode,
  baseName,
  sibling,
}: {
  mode: Extract<ScaffoldMode, { kind: "monorepo" }>;
  baseName: string;
  sibling: string;
}): boolean {
  return ["core", "plugins", mode.location].some((dir) =>
    fs.existsSync(path.join(mode.rootDir, dir, `${baseName}-${sibling}`)),
  );
}

/** The text of the initial changeset for a freshly scaffolded plugin. */
export function renderInitialChangeset({
  baseName,
  description,
  packageNames,
}: {
  baseName: string;
  description: string;
  packageNames: readonly string[];
}): string {
  const frontmatter = packageNames.map((name) => `"${name}": minor`).join("\n");
  const title = baseName
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
  return `---\n${frontmatter}\n---\n\nInitial release of the ${title} plugin.\n\n${description}\n`;
}

/**
 * Write ONE root changeset announcing the packages a monorepo scaffold
 * created. Changesets reads only the repo root `.changeset/`, so per-package
 * changeset files would never be picked up.
 */
export function writeMonorepoChangeset({
  rootDir,
  baseName,
  description,
  packageNames,
}: {
  rootDir: string;
  baseName: string;
  description: string;
  packageNames: readonly string[];
}): string {
  const dir = path.join(rootDir, ".changeset");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${baseName}-initial.md`);
  fs.writeFileSync(
    file,
    renderInitialChangeset({ baseName, description, packageNames }),
  );
  return file;
}

const CONTRIBUTE_PAGE = "docs/src/content/docs/developer-guide/reference/how-to-contribute.md";
const CONTRIBUTE_SECTION = "## Platform services";

/**
 * Add the row for a new plugin's extension point to the index "How to
 * contribute X", which names every extension point of this repository once.
 * Returns the page's path, or undefined when the repository has no such page.
 */
export function writeContributeRow({
  rootDir,
  baseName,
}: {
  rootDir: string;
  baseName: string;
}): string | undefined {
  const file = path.join(rootDir, CONTRIBUTE_PAGE);
  if (!fs.existsSync(file)) return undefined;
  const { pluginNameCamel, pluginTitle } = prepareTemplateData({
    baseName,
    pluginType: "backend-api",
    description: "",
  });
  // The generated page of the new package, below the catalog's own page.
  const guide = `${docsPath({ slug: APP_DOC_SLUGS.extensionCatalog })}${baseName}-backend-api/`;
  const row =
    `| A contribution to ${pluginTitle} | \`${baseName}.contributor\` (\`${pluginNameCamel}ExtensionPoint\`) | backend | ` +
    `\`@checkstack/${baseName}-backend-api\` | [Extension catalog: ${baseName}](${guide}) |`;
  const lines = fs.readFileSync(file, "utf8").split("\n");
  if (lines.includes(row)) return file;
  const section = lines.indexOf(CONTRIBUTE_SECTION);
  const table = lines.findIndex((line, index) => index > section && line.startsWith("| "));
  if (section === -1 || table === -1) {
    throw new Error(`${CONTRIBUTE_PAGE} has no table under "${CONTRIBUTE_SECTION}" to add ${baseName} to.`);
  }
  const end = lines.findIndex((line, index) => index > table && !line.startsWith("|"));
  lines.splice(end === -1 ? lines.length : end, 0, row);
  fs.writeFileSync(file, lines.join("\n"));
  return file;
}

/**
 * Directory holding the standalone-only root workspace templates (root
 * `package.json`, tsconfig, eslint, README, `.gitignore`, changeset
 * config). Rendered only by {@link scaffoldStandaloneRoot}.
 */
export const STANDALONE_ROOT_TEMPLATE_DIR = path.join(
  TEMPLATES_DIR,
  "standalone-root",
);

export interface ScaffoldStandaloneRootResult {
  /** The repo root directory the workspace files were written into. */
  rootDir: string;
  createdFiles: string[];
  templateData: TemplateData;
}

/**
 * Render the standalone repo's root workspace files into `rootDir`.
 *
 * This is the wrapper around the per-type trio that turns three loose
 * packages into an installable local Bun workspace: a private root
 * `package.json` with `workspaces: ["packages/*"]` and forwarding scripts
 * (`dev`/`pack`/`typecheck`/`lint`/`test`), a root tsconfig, a
 * self-contained eslint config, a `.gitignore`, a quickstart README, and a
 * changeset config. Standalone-only: the in-monorepo
 * `create` command never calls this.
 */
export function scaffoldStandaloneRoot({
  rootDir,
  baseName,
  description,
  packageScope = "checkstack",
  layout = "packages",
  withBackendApi = false,
  family,
  ownership,
  io,
}: {
  /** Who the workspace belongs to. */
  ownership: PluginOwnership;
  rootDir: string;
  baseName: string;
  description: string;
  packageScope?: string;
  /** `single` wires the root around one `packages/<name>` package. */
  layout?: PluginLayout;
  /** The workspace also holds the `<name>-backend-api` contract package. */
  withBackendApi?: boolean;
  /** The workspace holds a plugin family (see `families.ts`); `baseName` is its full plugin id. */
  family?: PluginFamily;
  io?: Partial<ScaffoldIo>;
}): ScaffoldStandaloneRootResult {
  registerHelpers();
  const resolvedIo: ScaffoldIo = { ...defaultIo(), ...io };

  // The root files describe the workspace as a whole, not one plugin type;
  // we reuse prepareTemplateData with a sentinel "plugin" type so the
  // pascal/camel/id derivations are available to the root templates.
  const templateData = prepareTemplateData({
    ownership,
    version: STANDALONE_VERSION,
    baseName,
    pluginType: "plugin",
    description,
    packageScope,
    layout,
    bundledTypes: withBackendApi ? ["backend-api"] : [],
    family,
  });

  const createdFiles = resolvedIo.copyTemplate({
    templateDir: STANDALONE_ROOT_TEMPLATE_DIR,
    targetDir: rootDir,
    data: templateData,
  });

  return { rootDir, createdFiles, templateData };
}

/**
 * Refresh the monorepo's TypeScript project references. No-op outside
 * `monorepo` mode (standalone repos do not use the root references graph).
 * Returns the exit status; non-zero means the refresh failed and the
 * caller should warn the user to run it manually.
 */
export function refreshMonorepoReferences({
  mode,
  io,
}: {
  mode: ScaffoldMode;
  io?: Partial<ScaffoldIo>;
}): number {
  if (mode.kind !== "monorepo") return 0;
  const resolvedIo: ScaffoldIo = { ...defaultIo(), ...io };
  return resolvedIo.refreshReferences();
}
