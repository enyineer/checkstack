import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard: on-call provider ids are plugin-qualified (`<pluginId>.<id>`), stored
 * on schedules and mapping rows, and the built-in schedule source is recognized
 * by its `kind: "builtin"` flag, never by a magic id.
 *
 * The bug class: a provider id is persisted. An unqualified id lets two plugins
 * collide, and a hard-coded `"native"` branch makes the built-in provider an
 * id special case every new feature has to remember. The unqualified `native`
 * and `goalert` were migrated by `core/oncall-backend/drizzle/0004_*.sql`.
 */
const ROOT = path.join(import.meta.dir, "..");
const PACKAGES = [
  "core/oncall-backend-api",
  "core/oncall-backend",
  "core/oncall-common",
  "core/oncall-frontend",
  "plugins/oncall-goalert-backend",
];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".tsbuild", "drizzle"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.(test|it\.test)\.tsx?$/.test(entry.name)
    )
      out.push(full);
  }
  return out;
}

const sources = PACKAGES.flatMap((pkg) =>
  sourceFiles(path.join(ROOT, pkg, "src")).map((file) => ({
    file: path.relative(ROOT, file),
    text: fs.readFileSync(file, "utf8"),
  })),
);

describe("on-call provider ids", () => {
  it('no source compares or assigns the unqualified provider ids "native" or "goalert"', () => {
    const offenders = sources
      .filter(({ text }) =>
        /provider(Id)?\s*(===|!==|=|:)\s*["'](native|goalert)["']/.test(text),
      )
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("the qualified native id is defined once, in oncall-common (the schema default is pinned by a test)", () => {
    const definitions = sources
      .filter(({ text }) => /["']oncall\.native["']/.test(text))
      .map(({ file }) => file);
    // The constant, and the drizzle schema default (drizzle-kit cannot import it).
    expect(definitions.toSorted()).toEqual([
      "core/oncall-backend/src/schema.ts",
      "core/oncall-common/src/schemas.ts",
    ]);
  });

  it("a provider migration that qualified the stored ids exists and covers both tables", () => {
    const migrations = fs
      .readdirSync(path.join(ROOT, "core/oncall-backend/drizzle"))
      .filter((file) => file.endsWith(".sql"))
      .map((file) =>
        fs.readFileSync(
          path.join(ROOT, "core/oncall-backend/drizzle", file),
          "utf8",
        ),
      );
    const qualified = migrations.find((sql) =>
      sql.includes("'oncall-goalert.goalert'"),
    );
    expect(qualified).toBeDefined();
    expect(qualified).toContain(
      `UPDATE "schedules" SET "provider_id" = 'oncall.native'`,
    );
    expect(qualified).toContain(
      `UPDATE "external_user_mappings" SET "provider_id" = 'oncall-goalert.goalert'`,
    );
  });

  it("every registry of on-call providers is an owned registry with qualified (prefix) ids", () => {
    const registries = sources.filter(({ text }) =>
      /createOwnedRegistry<(Schedule|PagingSync)Provider>/.test(text),
    );
    expect(registries.map(({ file }) => file).toSorted()).toEqual([
      "core/oncall-backend/src/paging-sync-providers.ts",
      "core/oncall-backend/src/providers.ts",
    ]);
    for (const { text } of registries)
      expect(text).toContain('idMode: "prefix"');
  });
});
