/**
 * Which stored account an external identity is recognized by, and that parallel
 * sign-in attempts cannot pass the failure cap together: REAL Postgres.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { eq } from "drizzle-orm";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { applyExternalLogin } from "./account-linking-store";
import {
  LOGIN_THROTTLE_MAX_FAILURES,
  releaseLoginAttempt,
  reserveLoginAttempt,
} from "./login-throttle";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())("external accounts (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  /** A user who signed in before under `accountId`. */
  const known = async ({ accountId, provider = "ldap" }: { accountId: string; provider?: string }) => {
    const id = crypto.randomUUID();
    const now = new Date();
    await testDb.db.insert(schema.user).values({
      id,
      email: `${id}@example.com`,
      name: accountId,
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
    });
    await testDb.db.insert(schema.account).values({
      id: crypto.randomUUID(),
      accountId,
      providerId: provider,
      userId: id,
      createdAt: now,
      updatedAt: now,
    });
    return id;
  };
  const accountIdsOf = async (userId: string) =>
    (
      await testDb.db
        .select({ accountId: schema.account.accountId })
        .from(schema.account)
        .where(eq(schema.account.userId, userId))
    ).map((row) => row.accountId);
  const signIn = (args: {
    accountId: string;
    previousAccountIds?: string[];
    createIfMissing?: boolean;
    email?: string;
  }) =>
    applyExternalLogin({
      db: testDb.db,
      providerId: "ldap",
      email: args.email ?? `${crypto.randomUUID()}@directory.test`,
      name: "N",
      password: undefined,
      issuer: undefined,
      linkIntent: undefined,
      emailIsPlaceholder: false,
      isRegistrationAllowed: async () => true,
      ...args,
    });

  it("recognizes an account stored in another letter case and leaves its id alone", async () => {
    const userId = await known({ accountId: "JDoe" });
    expect(await signIn({ accountId: "jdoe", previousAccountIds: ["jdoe"] })).toMatchObject({
      kind: "signed-in",
      userId,
      accountId: "JDoe",
      created: false,
    });
    expect(await accountIdsOf(userId)).toEqual(["JDoe"]);
  });

  it("moves an account stored under another name of the entry to its username", async () => {
    const userId = await known({ accountId: "Ann@Example.com" });
    const first = await signIn({
      accountId: "ann",
      previousAccountIds: ["ann", "ann@example.com"],
    });
    expect(first).toMatchObject({ kind: "signed-in", userId, accountId: "ann" });
    expect(await accountIdsOf(userId)).toEqual(["ann"]);
    // From now on every spelling leads to the same account.
    expect(await signIn({ accountId: "ann", previousAccountIds: ["ann"] })).toMatchObject({ userId });
  });

  it("prefers the exact id, and never looks at another provider's accounts", async () => {
    await known({ accountId: "BOB" });
    const exact = await known({ accountId: "bob" });
    await known({ accountId: "carl", provider: "saml" });
    expect(await signIn({ accountId: "bob", previousAccountIds: ["bob"] })).toMatchObject({ userId: exact });
    expect(await signIn({ accountId: "carl", previousAccountIds: ["carl"] })).toMatchObject({ created: true });
  });

  it("compares exactly for a strategy that names no other ids", async () => {
    await known({ accountId: "Dora" });
    expect(await signIn({ accountId: "dora" })).toMatchObject({ created: true });
  });

  it("without creating accounts, signs in who has one whatever the address, and refuses strangers", async () => {
    const userId = await known({ accountId: "erin" });
    expect(
      await signIn({ accountId: "erin", createIfMissing: false, email: "new-address@directory.test" }),
    ).toMatchObject({ kind: "signed-in", userId });
    expect(await signIn({ accountId: "frank", createIfMissing: false })).toEqual({ kind: "no-account" });
  });

  it("lets no more than the cap of parallel attempts through", async () => {
    const key = "login-throttle:it:parallel";
    const now = new Date();
    const results = await Promise.all(
      Array.from({ length: LOGIN_THROTTLE_MAX_FAILURES * 3 }, () =>
        reserveLoginAttempt({ db: testDb.db, key, now }),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(LOGIN_THROTTLE_MAX_FAILURES);
    // An attempt that was no wrong password makes room for exactly one more.
    await releaseLoginAttempt({ db: testDb.db, key, now });
    expect(await reserveLoginAttempt({ db: testDb.db, key, now })).toBe(true);
    expect(await reserveLoginAttempt({ db: testDb.db, key, now })).toBe(false);
  });

  it("never gives back more than was taken", async () => {
    const key = "login-throttle:it:floor";
    const now = new Date();
    await reserveLoginAttempt({ db: testDb.db, key, now });
    await releaseLoginAttempt({ db: testDb.db, key, now });
    await releaseLoginAttempt({ db: testDb.db, key, now });
    const [row] = await testDb.db
      .select({ count: schema.aiRateLimit.count })
      .from(schema.aiRateLimit)
      .where(eq(schema.aiRateLimit.key, key));
    expect(row?.count).toBe(0);
  });
});
