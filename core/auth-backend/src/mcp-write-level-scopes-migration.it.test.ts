/**
 * Integration test (real Postgres) of
 * `drizzle/0023_mcp_write_level_scopes_for_existing_clients.sql`.
 *
 * Better Auth only lets a client request scopes from its OWN stored `scopes`
 * list. MCP clients registered before the per-connection write levels existed
 * stored a list without `checkstack:write:none` / `checkstack:write:safe`, so
 * once discovery advertised them every sign-in failed with `invalid_scope`.
 * The migration grants the new level scopes to those clients without widening
 * anyone: `write:safe` only where `checkstack:write` was already allowed,
 * `write:none` (which expands to nothing) to every MCP-bundle client.
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { isIntegrationEnabled, withTestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const JournalSchema = z
  .object({ entries: z.array(z.object({ tag: z.string() }).passthrough()) })
  .passthrough();

/** A copy of the migrations folder holding only the chain up to `lastTag`. */
function migrationsUpTo({ lastTag }: { lastTag: string }): string {
  const dir = mkdtempSync(join(tmpdir(), "auth-migrations-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JournalSchema.parse(JSON.parse(readFileSync(journalPath, "utf8")));
  const end = journal.entries.findIndex((e) => e.tag === lastTag);
  if (end === -1) throw new Error(`no migration ${lastTag}`);
  writeFileSync(
    journalPath,
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, end + 1) }),
  );
  return dir;
}

const ClientRowSchema = z.object({
  client_id: z.string(),
  scopes: z.array(z.string()).nullable(),
});

describe.skipIf(!isIntegrationEnabled())("MCP write-level scopes migration (real Postgres)", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterAll(async () => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  });

  it("applies on a fresh database", async () => {
    const testDb = await withTestDb({ schema, migrationsFolder });
    cleanups.push(() => testDb.dispose());
  });

  it("lets existing clients request the write levels they could already reach, and no more", async () => {
    const partial = migrationsUpTo({ lastTag: "0022_overconfident_fixer" });
    cleanups.push(() => rmSync(partial, { recursive: true, force: true }));
    const before = await withTestDb({ schema, migrationsFolder: partial });
    await before.pool.query(
      `INSERT INTO oauth_client (id, client_id, scopes, redirect_uris) VALUES
         ('c-write', 'write-client', ARRAY['openid','checkstack:read','checkstack:write','offline_access'], ARRAY['http://localhost:1/cb']),
         ('c-read', 'read-client', ARRAY['openid','checkstack:read'], ARRAY['http://localhost:1/cb']),
         ('c-done', 'done-client', ARRAY['checkstack:read','checkstack:write','checkstack:write:none','checkstack:write:safe'], ARRAY['http://localhost:1/cb']),
         ('c-rules', 'rules-client', ARRAY['openid','incident.incident.read'], ARRAY['http://localhost:1/cb']),
         ('c-null', 'null-client', NULL, ARRAY['http://localhost:1/cb'])`,
    );
    await before.pool.end();

    const after = await withTestDb({
      schema,
      migrationsFolder,
      schemaName: before.schema,
    });
    cleanups.push(() => after.dispose());
    const { rows } = await after.pool.query(
      "SELECT client_id, scopes FROM oauth_client ORDER BY client_id",
    );
    const byId = new Map(
      z.array(ClientRowSchema).parse(rows).map((r) => [r.client_id, r.scopes]),
    );

    // A write client may now pick any level it could already reach.
    expect(byId.get("write-client")).toEqual([
      "openid",
      "checkstack:read",
      "checkstack:write",
      "offline_access",
      "checkstack:write:none",
      "checkstack:write:safe",
    ]);
    // A read-only client gains the no-write marker only: never a write scope.
    expect(byId.get("read-client")).toEqual([
      "openid",
      "checkstack:read",
      "checkstack:write:none",
    ]);
    // Already up to date: unchanged, no duplicates.
    expect(byId.get("done-client")).toEqual([
      "checkstack:read",
      "checkstack:write",
      "checkstack:write:none",
      "checkstack:write:safe",
    ]);
    // Not an MCP-bundle client (explicit rules only): left alone.
    expect(byId.get("rules-client")).toEqual(["openid", "incident.incident.read"]);
    // NULL falls back to the server's full scope list: left alone.
    expect(byId.get("null-client")).toBeNull();
  });
});
