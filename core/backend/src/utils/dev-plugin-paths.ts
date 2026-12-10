import fs from "node:fs";
import path from "node:path";

/**
 * The package root (the directory holding `package.json`, and so the plugin's
 * `drizzle/` folder) of a plugin module file, found by walking up from the
 * module. Used by the dev server to run the migrations of the platform
 * plugins it co-loads: they are imported by file path, so their root is not
 * known otherwise, and without their migrations a fresh database (for example
 * the embedded one) has none of their tables.
 */
export function findPackageRoot({
  modulePath,
  exists = (candidate) => fs.existsSync(candidate),
}: {
  modulePath: string;
  exists?: (candidate: string) => boolean;
}): string | undefined {
  let dir = path.dirname(modulePath);
  for (;;) {
    if (exists(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}
