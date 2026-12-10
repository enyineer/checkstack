/**
 * Pure manifest checks for `checkstack-scripts doctor` and `plugin-pack`:
 * `package.json` validity, entry points, bundle siblings and the plugin id.
 *
 * The plugin id lives in code (`pluginMetadata` in the plugin's `*-common`).
 * `package.json#checkstack.pluginId` is optional: `plugin-pack` writes the
 * code's id into the packed manifest, and when the source declares one it MUST
 * equal the code's.
 */
import {
  installPackageMetadataSchema,
  type PluginPackageType,
} from "@checkstack/common";

export type ManifestCheck = "manifest" | "metadata" | "plugin-id";

export interface ManifestFinding {
  check: ManifestCheck;
  message: string;
}

/** The source file a package type loads as its entry point. */
export const ENTRY_POINT_BY_TYPE: Record<PluginPackageType, string> = {
  common: "src/index.ts",
  backend: "src/index.ts",
  frontend: "src/index.tsx",
};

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
 * Compare `package.json#checkstack.pluginId` with the ids the package's code
 * declares. An absent manifest id is fine (pack derives it); a different one is
 * not.
 */
export function auditPluginId({
  declaredId,
  codeIds,
}: {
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
