import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** The SQL text a plugin migration runs with: `"public".` references removed. */
export function stripPublicSchemaFromSql({ sql }: { sql: string }): string {
  return sql.replaceAll('"public".', "");
}

/**
 * Prepare a plugin's drizzle folder for the migrator: copy it to a fresh temp
 * directory and strip `"public".` schema references from every `.sql` file in
 * the COPY, so the statements resolve through the plugin's search_path.
 *
 * The source folder is never written to. (It used to be rewritten in place,
 * which dirtied the checkout on every local backend start whenever a committed
 * migration contained `"public".`, and fails on a read-only image.) The SQL the
 * migrator hashes is exactly the stripped text it always ran, so databases that
 * were migrated before this change see identical migrations.
 *
 * Call `cleanup()` once the migrations have run.
 */
export function prepareRuntimeMigrationsFolder({
  migrationsFolder,
}: {
  migrationsFolder: string;
}): { folder: string; cleanup: () => void } {
  const folder = fs.mkdtempSync(
    path.join(os.tmpdir(), "checkstack-migrations-"),
  );
  fs.cpSync(migrationsFolder, folder, { recursive: true });
  for (const file of fs.readdirSync(folder)) {
    if (!file.endsWith(".sql")) continue;
    const filePath = path.join(folder, file);
    const content = fs.readFileSync(filePath, "utf8");
    const fixed = stripPublicSchemaFromSql({ sql: content });
    if (fixed !== content) fs.writeFileSync(filePath, fixed, "utf8");
  }
  return {
    folder,
    cleanup: () => fs.rmSync(folder, { recursive: true, force: true }),
  };
}
