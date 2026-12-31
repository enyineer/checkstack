/**
 * Integration test (real Postgres) for the manual external-user mappings: the
 * upsert, the per-connection scoping, the clear, the deleted-user cleanup and
 * the combined manual-then-email resolution.
 *
 * Gated behind CHECKSTACK_IT=1 like every `*.it.test.ts`.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { ExternalUserMappings } from "./user-mapping";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const prod = { providerId: "goalert", connectionRef: "conn-prod" };
const staging = { providerId: "goalert", connectionRef: "conn-staging" };
const ref = (
  externalId: string,
  email: string | null,
  name: string | null = externalId,
) => ({
  externalId,
  name,
  email,
  checkstackUserId: null,
});

describe.skipIf(!isIntegrationEnabled())("ExternalUserMappings", () => {
  let testDb: TestDb<typeof schema>;
  let mappings: ExternalUserMappings;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    mappings = new ExternalUserMappings(
      testDb.db,
      async () => new Map([["alice@x.test", "u-alice"]]),
    );
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.pool.query("TRUNCATE external_user_mappings");
  });

  it("maps by verified email, a manual mapping wins and replaces itself", async () => {
    const people = [
      ref("g-alice", "alice@x.test"),
      ref("g-bob", "bob@x.test"),
      ref("g-eve", null),
    ];
    expect([
      ...(await mappings.resolve({ scope: prod, refs: people })).entries(),
    ]).toEqual([["g-alice", { userId: "u-alice", source: "email" }]]);

    await mappings.setMapping({
      scope: prod,
      externalId: "g-bob",
      externalName: "Bob",
      userId: "u-bob",
    });
    await mappings.setMapping({
      scope: prod,
      externalId: "g-bob",
      externalName: "Bob",
      userId: "u-bob-2",
    });
    await mappings.setMapping({
      scope: prod,
      externalId: "g-alice",
      externalName: "Alice",
      userId: "u-other",
    });
    const resolved = await mappings.resolve({ scope: prod, refs: people });
    expect(resolved.get("g-bob")).toEqual({
      userId: "u-bob-2",
      source: "manual",
    });
    expect(resolved.get("g-alice")).toEqual({
      userId: "u-other",
      source: "manual",
    });
    expect(
      (await testDb.pool.query("SELECT 1 FROM external_user_mappings"))
        .rowCount,
    ).toBe(2);
  });

  it("a mapping is per connection", async () => {
    await mappings.setMapping({
      scope: prod,
      externalId: "g-bob",
      externalName: null,
      userId: "u-bob",
    });
    expect(
      (await mappings.resolve({ scope: staging, refs: [ref("g-bob", null)] }))
        .size,
    ).toBe(0);
    expect(
      (await mappings.resolve({ scope: prod, refs: [ref("g-bob", null)] }))
        .size,
    ).toBe(1);
  });

  it("clears a mapping and a deleted user's mappings", async () => {
    await mappings.setMapping({
      scope: prod,
      externalId: "g-bob",
      externalName: null,
      userId: "u-bob",
    });
    await mappings.setMapping({
      scope: prod,
      externalId: "g-carl",
      externalName: null,
      userId: "u-carl",
    });
    await mappings.setMapping({
      scope: prod,
      externalId: "g-bob",
      externalName: null,
      userId: null,
    });
    expect([
      ...(await mappings.manualMappings({ scope: prod })).keys(),
    ]).toEqual(["g-carl"]);
    await mappings.removeUser({ userId: "u-carl" });
    expect((await mappings.manualMappings({ scope: prod })).size).toBe(0);
  });

  it("describes people, unmapped first", async () => {
    await mappings.setMapping({
      scope: prod,
      externalId: "g-bob",
      externalName: "Bob",
      userId: "u-bob",
    });
    const described = await mappings.describePeople({
      scope: prod,
      refs: [
        ref("g-alice", "alice@x.test", "Alice"),
        ref("g-bob", "bob@x.test", "Bob"),
        ref("g-zed", "zed@x.test", "Zed"),
        ref("g-zed", "zed@x.test", "Zed"),
      ],
    });
    expect(described.map((p) => [p.externalId, p.userId, p.source])).toEqual([
      ["g-zed", null, null],
      ["g-alice", "u-alice", "email"],
      ["g-bob", "u-bob", "manual"],
    ]);
  });
});
