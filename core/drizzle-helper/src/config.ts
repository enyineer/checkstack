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
 * Migrations are append-only: this never moves the folder, so existing
 * journals keep resolving.
 */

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

/**
 * The `drizzle-kit generate` arguments. Passed as flags, not as a config file:
 * a config file of this package lives in the plugin's `node_modules`, where a
 * drizzle-kit running on Node refuses to load TypeScript.
 */
export function drizzleKitArgs({ schemaPath }: { schemaPath: string }): string[] {
  return [
    "generate",
    "--dialect",
    "postgresql",
    "--schema",
    schemaPath,
    "--out",
    BACKEND_MIGRATIONS_DIR,
  ];
}

export type GeneratePlan =
  | { kind: "generate"; schemaPath: string }
  /** A backend without a schema module: legitimate, there is nothing to do. */
  | { kind: "noTables"; schemaPath: string }
  | { kind: "notABackend" };

/** What `checkstack-migrate-generate` does in the current folder. */
export function planGenerate({
  exists,
  readPackageJson,
}: {
  /** Whether a path relative to the package folder exists. */
  exists: (relativePath: string) => boolean;
  /** The text of the folder's `package.json`; throws when there is none. */
  readPackageJson: () => string;
}): GeneratePlan {
  const schemaPath = resolveSchemaPath({ exists });
  if (schemaPath) return { kind: "generate", schemaPath };
  try {
    const pkg = JSON.parse(readPackageJson()) as {
      checkstack?: { type?: string };
    };
    if (pkg.checkstack?.type === "backend") {
      return { kind: "noTables", schemaPath: BACKEND_SCHEMA_PATH };
    }
    if (pkg.checkstack?.type === "plugin") {
      return { kind: "noTables", schemaPath: SINGLE_PACKAGE_SCHEMA_PATH };
    }
  } catch {
    // No readable package.json: not a package folder.
  }
  return { kind: "notABackend" };
}
