/**
 * Pure manifest checks for `checkstack-scripts doctor` and `plugin-pack`:
 * `package.json` validity, entry points, bundle siblings and the plugin id.
 *
 * The plugin id lives in code (`pluginMetadata` in the plugin's `*-common`).
 * `package.json#checkstack.pluginId` is optional: `plugin-pack` writes the
 * code's id into the packed manifest, and when the source declares one it MUST
 * equal the code's.
 */
import path from "node:path";
import {
  PLUGIN_PARTS,
  PLUGIN_PART_EXPORTS,
  PLUGIN_PART_SOURCES,
  exportTarget,
  installPackageMetadataSchema,
  isFirstPartyPackage,
  type PluginPart,
} from "@checkstack/common";
import { isReservedPluginId } from "../utils/validation";

export type ManifestCheck = "manifest" | "metadata" | "plugin-id" | "layering";

export interface ManifestFinding {
  check: ManifestCheck;
  message: string;
}

/** The source file a package of the three-package form loads as its entry point. */
export const ENTRY_POINT_BY_TYPE: Record<
  PluginPart | "backend-api",
  string
> = {
  common: "src/index.ts",
  "backend-api": "src/index.ts",
  backend: "src/index.ts",
  frontend: "src/index.tsx",
};

/**
 * The source file of each part of a single-package plugin: what its
 * `exports` map declares (`./common`, `./backend`, `./frontend`), falling
 * back to the conventional `src/<part>/index.ts(x)`. Paths are relative to the
 * package, without a leading `./`.
 */
export function pluginPartEntries({
  pkg,
}: {
  pkg: Record<string, unknown>;
}): Record<PluginPart, string> {
  const entry = (part: PluginPart): string =>
    (
      exportTarget({ exports: pkg.exports, subpath: PLUGIN_PART_EXPORTS[part] }) ??
      PLUGIN_PART_SOURCES[part]
    ).replace(/^\.\//, "");
  return {
    common: entry("common"),
    backend: entry("backend"),
    frontend: entry("frontend"),
  };
}

/** The directory a single-package plugin part keeps its modules in. */
export function pluginPartDir({
  pkg,
  part,
}: {
  pkg: Record<string, unknown>;
  part: PluginPart;
}): string {
  return path.dirname(pluginPartEntries({ pkg })[part]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The file `package.json` names as the package entry (`exports["."]` or `main`). */
export function declaredEntryPoint({
  pkg,
}: {
  pkg: Record<string, unknown>;
}): string | undefined {
  const exportsField = pkg.exports;
  if (isRecord(exportsField)) {
    const root = exportsField["."];
    if (typeof root === "string") return root;
    if (isRecord(root)) {
      for (const key of ["import", "default", "types"]) {
        const value = root[key];
        if (typeof value === "string") return value;
      }
    }
  }
  return typeof pkg.main === "string" ? pkg.main : undefined;
}

/**
 * Check one package's `package.json`.
 *
 * @param fileExists whether a path relative to the package directory exists.
 * @param knownPackages names of the workspace packages a `checkstack.bundle`
 *   may list; omit when no workspace is known (a standalone package).
 */
export function auditManifest({
  pkg,
  fileExists,
  knownPackages,
}: {
  pkg: unknown;
  fileExists: (relativePath: string) => boolean;
  knownPackages?: ReadonlySet<string>;
}): ManifestFinding[] {
  const findings: ManifestFinding[] = [];
  const parsed = installPackageMetadataSchema.safeParse(pkg);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      findings.push({
        check: "manifest",
        message: `package.json ${issue.path.join(".") || "(root)"}: ${issue.message}`,
      });
    }
    return findings;
  }

  const manifest = parsed.data;
  const raw = pkg as Record<string, unknown>;
  const type = manifest.checkstack.type;

  if (type === "plugin") {
    findings.push(...auditSinglePackage({ raw, fileExists }));
  } else {
    const entry = declaredEntryPoint({ pkg: raw });
    if (!entry) {
      findings.push({
        check: "manifest",
        message: `package.json declares no entry point. Add \`"main": "${ENTRY_POINT_BY_TYPE[type]}"\` and an \`exports["."]\` entry.`,
      });
    } else if (!fileExists(entry.replace(/^\.\//, ""))) {
      findings.push({
        check: "manifest",
        message: `The entry point \`${entry}\` does not exist.`,
      });
    }
    if (!fileExists(ENTRY_POINT_BY_TYPE[type])) {
      findings.push({
        check: "manifest",
        message: `A ${type} plugin needs \`${ENTRY_POINT_BY_TYPE[type]}\` (the module the host loads).`,
      });
    }
  }

  if (knownPackages) {
    for (const sibling of manifest.checkstack.bundle ?? []) {
      if (!knownPackages.has(sibling)) {
        findings.push({
          check: "manifest",
          message: `checkstack.bundle lists \`${sibling}\`, which is not a package of this workspace.`,
        });
      }
    }
  }
  return findings;
}

/**
 * The single-package checks: the three `exports` entry points exist, and the
 * packed tarball ships the built frontend remote (`dist`), the sources the
 * backend runs from and the migrations.
 */
function auditSinglePackage({
  raw,
  fileExists,
}: {
  raw: Record<string, unknown>;
  fileExists: (relativePath: string) => boolean;
}): ManifestFinding[] {
  const findings: ManifestFinding[] = [];
  const entries = pluginPartEntries({ pkg: raw });
  for (const part of PLUGIN_PARTS) {
    if (!fileExists(entries[part])) {
      findings.push({
        check: "manifest",
        message: `The ${part} entry point \`${entries[part]}\` (exports \`${PLUGIN_PART_EXPORTS[part]}\`) does not exist.`,
      });
    }
  }
  const files = Array.isArray(raw.files) ? raw.files : undefined;
  const shipped = ["src", "dist", ...(fileExists("drizzle") ? ["drizzle"] : [])];
  const missing = shipped.filter((entry) => !files?.includes(entry));
  if (missing.length > 0) {
    findings.push({
      check: "manifest",
      message: `package.json \`files\` must list ${shipped.map((entry) => `\`${entry}\``).join(", ")} so the packed plugin carries its sources, its built frontend remote and its migrations (missing: ${missing.join(", ")}).`,
    });
  }
  const scripts = (raw.scripts ?? {}) as Record<string, unknown>;
  if (typeof scripts.build !== "string") {
    findings.push({
      check: "manifest",
      message:
        "package.json needs a `build` script that builds the frontend remote (`vite build`), which `plugin-pack` runs before packing.",
    });
  }
  return findings;
}

/**
 * Compare `package.json#checkstack.pluginId` with the ids the package's code
 * declares. An absent manifest id is fine (pack derives it); a different one is
 * not.
 */
export function auditPluginId({
  packageName,
  declaredId,
  codeIds,
}: {
  packageName: string;
  declaredId: string | undefined;
  codeIds: readonly string[];
}): ManifestFinding[] {
  const unique = [...new Set(codeIds)];
  if (unique.length === 0) {
    return [
      {
        check: "plugin-id",
        message:
          "No plugin metadata found in the package entry point. Export `pluginMetadata` (`definePluginMetadata({ pluginId, title })`) from the common package, or a plugin created with `createBackendPlugin` / `createFrontendPlugin`.",
      },
    ];
  }
  if (unique.length > 1) {
    return [
      {
        check: "plugin-id",
        message: `The package entry point declares more than one plugin id (${unique.join(", ")}). A package belongs to one plugin.`,
      },
    ];
  }
  if (!isFirstPartyPackage({ name: packageName }) && isReservedPluginId(unique[0]!)) {
    return [
      {
        check: "plugin-id",
        message: `The plugin id "${unique[0]}" belongs to a built-in plugin, so no platform would install this package. Change pluginId in definePluginMetadata. [CSP106]`,
      },
    ];
  }
  if (declaredId !== undefined && declaredId !== unique[0]) {
    return [
      {
        check: "plugin-id",
        message: `package.json checkstack.pluginId is "${declaredId}" but the code declares "${unique[0]}". The code is the source of truth: remove \`checkstack.pluginId\` from package.json (\`plugin-pack\` writes it) or set it to "${unique[0]}".`,
      },
    ];
  }
  return [];
}

/**
 * The plugin ids a loaded entry module declares: any export that is plugin
 * metadata (`{ pluginId }`) or a plugin carrying it (`{ metadata: { pluginId } }`).
 */
export function pluginIdsInModule({
  module,
}: {
  module: Record<string, unknown>;
}): string[] {
  const ids = new Set<string>();
  for (const exported of Object.values(module)) {
    if (!isRecord(exported)) continue;
    if (typeof exported.pluginId === "string") ids.add(exported.pluginId);
    const metadata = exported.metadata;
    if (isRecord(metadata) && typeof metadata.pluginId === "string") {
      ids.add(metadata.pluginId);
    }
  }
  return [...ids];
}

/** The display titles the module's plugin metadata declares (a missing one is `undefined`). */
export function pluginTitlesInModule({
  module,
}: {
  module: Record<string, unknown>;
}): Array<string | undefined> {
  const titles: Array<string | undefined> = [];
  for (const exported of Object.values(module)) {
    if (!isRecord(exported)) continue;
    if (typeof exported.pluginId === "string") {
      titles.push(typeof exported.title === "string" ? exported.title : undefined);
    }
  }
  return titles;
}
