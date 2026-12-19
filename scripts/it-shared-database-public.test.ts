/**
 * Guard: an integration test never writes the shared database's `public` schema.
 *
 * The Integration job runs every `*.it.test.ts` against ONE Postgres database.
 * A file that creates or fills a `public.<table>` there leaves it behind for the
 * files that run after it, and the order Bun runs them in is not stable. One
 * did exactly that (`public.plugin_configs`): a later file booted a backend whose
 * core migrations then died with `relation "plugin_configs" already exists`, on
 * some runs only. `withTestDb()` isolates a file in a throwaway SCHEMA; a file
 * that needs `public` (the app's fixed names) must own a DATABASE instead, i.e.
 * create one with `CREATE DATABASE` (or the scaffold `createThrowawayDatabase`).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dir, "..");

const PUBLIC_WRITE =
  /\b(?:CREATE\s+(?:UNLOGGED\s+)?(?:TABLE|INDEX|TYPE|SEQUENCE|VIEW)(?:\s+IF\s+NOT\s+EXISTS)?|INSERT\s+INTO|DELETE\s+FROM|UPDATE|ALTER\s+TABLE|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|TRUNCATE(?:\s+TABLE)?)\s+"?public"?\./gi;

export function findPublicWrites({ source }: { source: string }): string[] {
  if (/CREATE\s+DATABASE|createThrowawayDatabase/i.test(source)) return [];
  return [...source.matchAll(PUBLIC_WRITE)].map((match) => match[0]);
}

function itTestFiles(): string[] {
  return spawnSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "*.it.test.ts"],
    { cwd: ROOT, encoding: "utf8" },
  )
    .stdout.split("\n")
    .filter((file) => file.length > 0 && !file.includes("node_modules/"));
}

describe("integration tests keep out of the shared database's public schema", () => {
  it("flags a public-schema write in a file that does not own a database", () => {
    expect(
      findPublicWrites({
        source: "await pool.query(`CREATE TABLE IF NOT EXISTS public.plugin_configs (x int)`)",
      }),
    ).toHaveLength(1);
    expect(
      findPublicWrites({ source: "`INSERT INTO public.plugin_configs VALUES (1)`" }),
    ).toHaveLength(1);
    expect(
      findPublicWrites({
        source: "CREATE DATABASE \"d\"; CREATE TABLE public.plugin_configs (x int)",
      }),
    ).toEqual([]);
    expect(findPublicWrites({ source: "SELECT * FROM public.plugin_configs" })).toEqual([]);
  });

  it("no integration test writes public.* in the shared database", () => {
    const offenders = itTestFiles().flatMap((file) => {
      let source: string;
      try {
        source = readFileSync(path.join(ROOT, file), "utf8");
      } catch {
        return [];
      }
      return findPublicWrites({ source }).map((hit) => `${file}: ${hit}`);
    });
    expect(offenders).toEqual([]);
  });
});
