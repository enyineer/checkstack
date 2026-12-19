/**
 * The ONE drizzle-kit configuration every backend package generates its
 * migrations with.
 *
 * The platform's plugin loader applies migrations from `<package>/drizzle`
 * and a plugin's tables live in `<package>/src/schema.ts`, so generation
 * always reads the schema there and always writes the SQL, the journal and
 * the snapshots there. Both paths are relative to the working directory, so
 * the same config serves every package: run `checkstack-migrate-generate`
 * (the `generate` script of every backend) from the package folder.
 *
 * Migrations are append-only (`.claude/rules/migrations.md`): this config
 * never moves the folder, so existing journals keep resolving.
 */
import fs from "node:fs";

export interface BackendDrizzleConfig {
  readonly dialect: "postgresql";
  /** The schema module, relative to the package folder. */
  readonly schema: string;
  /** Where migrations are written, relative to the package folder. */
  readonly out: string;
}

/** The schema module a backend package declares its tables in. */
export const BACKEND_SCHEMA_PATH = "./src/schema.ts";

/**
 * The schema module of a single-package plugin (`checkstack.type: "plugin"`),
 * whose backend part lives under `src/backend`. Its migrations still live in
 * the package's `drizzle/` folder.
 */
export const SINGLE_PACKAGE_SCHEMA_PATH = "./src/backend/schema.ts";

/**
 * The schema module of the package in the working folder: `src/schema.ts` of a
 * backend package, `src/backend/schema.ts` of a single-package plugin.
 * `undefined` when neither exists.
 */
export function resolveSchemaPath({
  exists,
}: {
  /** Whether a path relative to the package folder exists. */
  exists: (relativePath: string) => boolean;
}): string | undefined {
  return [BACKEND_SCHEMA_PATH, SINGLE_PACKAGE_SCHEMA_PATH].find((candidate) =>
    exists(candidate),
  );
}

/** The folder the plugin loader reads migrations from. */
export const BACKEND_MIGRATIONS_DIR = "./drizzle";

export function backendDrizzleConfig({
  exists = (relativePath) => fs.existsSync(relativePath),
}: {
  exists?: (relativePath: string) => boolean;
} = {}): BackendDrizzleConfig {
  return {
    dialect: "postgresql",
    schema: resolveSchemaPath({ exists }) ?? BACKEND_SCHEMA_PATH,
    out: BACKEND_MIGRATIONS_DIR,
  };
}
