import fs from "node:fs";
import path from "node:path";
import {
  backendEntryFile,
  backendModuleSpecifier,
} from "@checkstack/common";
import type { BackendPlugin } from "@checkstack/backend-api";
import { rootLogger } from "../logger";

/** Imports a module by specifier or absolute path (injectable for tests). */
export type ModuleImporter = (specifier: string) => Promise<unknown>;

/**
 * The module file a package row's backend part lives in, resolved from its
 * `package.json` (for a single-package plugin, its `./backend` export). Falls
 * back to the package directory itself, which the runtime resolves through the
 * package's `main` / `exports["."]`.
 */
export function resolveBackendModulePath({
  packagePath,
  type,
}: {
  packagePath: string;
  type: string;
}): string {
  if (type !== "plugin") return packagePath;
  const pkgJsonPath = path.join(packagePath, "package.json");
  if (!fs.existsSync(pkgJsonPath)) return packagePath;
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as Record<
    string,
    unknown
  >;
  const entry = backendEntryFile({ pkg });
  return entry ? path.join(packagePath, entry) : packagePath;
}

/**
 * Import the backend module of an installed or monorepo-local package row.
 *
 * Tries the package by name first (its `./backend` entry point for a
 * single-package plugin, its main entry otherwise), then the on-disk path. Both
 * layouts end up at a module whose default export is the `BackendPlugin`, so
 * everything after this point is layout-agnostic.
 */
export async function importBackendModule({
  name,
  path: packagePath,
  type,
  runtimeInstalled = false,
  importer = (specifier) => import(specifier),
}: {
  name: string;
  path: string;
  type: string;
  /**
   * A package installed at runtime (`plugins.is_uninstallable`). It is
   * imported by the REAL path of its install, never by name: Bun caches a
   * module by its real path, and every install gets its own, so a reinstall
   * loads the new code (and its own dependencies) instead of the copy this
   * process already imported. See `runtime-package-dir.ts`.
   */
  runtimeInstalled?: boolean;
  importer?: ModuleImporter;
}): Promise<{ default: BackendPlugin }> {
  if (runtimeInstalled) {
    const modulePath = resolveBackendModulePath({
      packagePath: fs.realpathSync(packagePath),
      type,
    });
    return (await importer(modulePath)) as { default: BackendPlugin };
  }
  try {
    return (await importer(
      backendModuleSpecifier({ packageName: name, type }),
    )) as { default: BackendPlugin };
  } catch {
    const modulePath = resolveBackendModulePath({ packagePath, type });
    rootLogger.debug(
      `   -> Package name import failed, trying path: ${modulePath}`,
    );
    return (await importer(modulePath)) as { default: BackendPlugin };
  }
}
