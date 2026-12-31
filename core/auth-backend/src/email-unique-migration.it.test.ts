/**
 * Integration test (real Postgres) of `drizzle/0020_skinny_vermin.sql`: email
 * becomes unique regardless of case. Runs the chain up to 0019 into a
 * throwaway schema, seeds users whose addresses differ only by case (the old
 * case-sensitive unique constraint allowed them), applies the rest and checks
 * that the oldest user keeps the address, every later variant gets a marked,
 * unverified address with an audit event, and nothing is deleted.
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

const UserRowSchema = z.object({
  id: z.string(),
  email: z.string(),
  email_verified: z.boolean(),
  invited_pending: z.boolean(),
});

describe.skipIf(!isIntegrationEnabled())("email case-insensitive uniqueness migration (real Postgres)", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterAll(async () => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  });

  it("applies on a fresh database", async () => {
    const testDb = await withTestDb({ schema, migrationsFolder });
    cleanups.push(() => testDb.dispose());
    const index = await testDb.pool.query(
      "SELECT indexdef FROM pg_indexes WHERE indexname = 'user_email_lower_uidx' AND schemaname = $1",
      [testDb.schema],
    );
    expect(index.rows).toHaveLength(1);
  });

  it("resolves existing case variants on a populated database, then enforces uniqueness", async () => {
    const partial = migrationsUpTo({ lastTag: "0019_tiresome_makkari" });
    cleanups.push(() => rmSync(partial, { recursive: true, force: true }));
    const before = await withTestDb({ schema, migrationsFolder: partial });
    await before.pool.query(
      `INSERT INTO "user" (id, name, email, email_verified, invited_pending, created_at, updated_at) VALUES
         ('u-old', 'Old', 'jane@example.com', true, false, '2025-01-01', '2025-01-01'),
         ('u-mid', 'Mid', 'Jane@Example.com', true, true, '2025-02-01', '2025-02-01'),
         ('u-new', 'New', 'JANE@EXAMPLE.COM', false, false, '2025-03-01', '2025-03-01'),
         ('u-solo', 'Solo', 'Solo@Example.com', true, false, '2025-01-01', '2025-01-01'),
         ('u-noat', 'NoAt', 'ldapuser', false, false, '2025-01-01', '2025-01-01'),
         ('u-noat2', 'NoAt2', 'LDAPUSER', false, false, '2025-02-01', '2025-02-01')`,
    );
    await before.pool.query(
      `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES
         ('a-mid', 'u-mid', 'credential', 'u-mid', 'hash', '2025-02-01', '2025-02-01')`,
    );
    await before.pool.end();

    const after = await withTestDb({
      schema,
      migrationsFolder,
      schemaName: before.schema,
    });
    cleanups.push(() => after.dispose());

    const users = z
      .array(UserRowSchema)
      .parse(
        (
          await after.pool.query(
            `SELECT id, email, email_verified, invited_pending FROM "user" ORDER BY id`,
          )
        ).rows,
      );
    const byId = new Map(users.map((u) => [u.id, u]));
    // Nothing deleted.
    expect(users).toHaveLength(6);
    // The oldest keeps its address and flags; a unique address is untouched.
    expect(byId.get("u-old")).toMatchObject({ email: "jane@example.com", email_verified: true });
    expect(byId.get("u-solo")?.email).toBe("Solo@Example.com");
    expect(byId.get("u-noat")?.email).toBe("ldapuser");
    // Later variants get a marked address, lose verification and the invite.
    expect(byId.get("u-mid")).toEqual({
      id: "u-mid",
      email: "Jane+dup-u-mid@Example.com",
      email_verified: false,
      invited_pending: false,
    });
    expect(byId.get("u-new")?.email).toBe("JANE+dup-u-new@EXAMPLE.COM");
    expect(byId.get("u-noat2")?.email).toBe("LDAPUSER+dup-u-noat2");
    // Their accounts survive.
    const accounts = await after.pool.query(`SELECT id FROM account WHERE user_id = 'u-mid'`);
    expect(accounts.rows).toHaveLength(1);

    // Each rename is audited with the previous address.
    const audit = z
      .array(z.object({ target_user_id: z.string(), details: z.record(z.string(), z.unknown()) }))
      .parse(
        (
          await after.pool.query(
            `SELECT target_user_id, details FROM auth_identity_audit_events
             WHERE action = 'email-deduplicated' ORDER BY target_user_id`,
          )
        ).rows,
      );
    expect(audit.map((a) => a.target_user_id)).toEqual(["u-mid", "u-new", "u-noat2"]);
    expect(audit[0]?.details).toEqual({
      previousEmail: "Jane@Example.com",
      newEmail: "Jane+dup-u-mid@Example.com",
    });

    // From now on a case variant cannot be created.
    let failed = false;
    try {
      await after.pool.query(
        `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
         VALUES ('u-x', 'X', 'SOLO@example.com', false, now(), now())`,
      );
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
  });
});
