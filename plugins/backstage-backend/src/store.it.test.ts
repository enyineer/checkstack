/**
 * The link store and the 0005 migration against a real Postgres (the IT lane,
 * `CHECKSTACK_IT=1`).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";

import * as schema from "./schema";
import { createBackstageLinkStore } from "./store";

const FOLDER = path.resolve(import.meta.dir, "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("Backstage link store (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder: FOLDER });
  });
  afterAll(() => testDb.dispose());
  beforeEach(async () => {
    await testDb.db.delete(schema.backstageEntityLinks);
    await testDb.db.delete(schema.backstageManagedTeams);
  });
  const store = () => createBackstageLinkStore({ db: testDb.db });
  const links = async () =>
    (await store().listAll())
      .map((row) => `${row.entityRef} ${row.systemId}${row.ignored ? " rejected" : ""}`)
      .toSorted();

  it("drops what a provider's catalog no longer declares, and nothing else", async () => {
    const s = store();
    const report = (entityRef: string, systemId: string, providerId?: string) =>
      s.upsert({ entityRef, systemId, location: "url:x", providerId });
    await report("component:default/a", "old", "p1");
    await report("component:default/a", "new", "p1");
    await report("component:default/a", "other-provider", "p2");
    await report("component:default/a", "by-hand");
    await report("component:default/a", "no", "p1");
    await s.setIgnored({ entityRef: "component:default/a", systemId: "no", ignoredBy: "u1" });
    await s.upsertImported({ entityRef: "component:default/a", systemId: "imported", location: "i" });

    const removed = await s.removeUndeclared({
      providerId: "p1",
      declared: [{ entityRef: "component:default/a", systemId: "new" }],
    });
    expect(removed).toBe(1);
    expect(await links()).toEqual([
      "component:default/a by-hand",
      "component:default/a imported",
      "component:default/a new",
      "component:default/a no rejected",
      "component:default/a other-provider",
    ]);
  });

  it("forgets that a deleted system got its team", async () => {
    const s = store();
    await s.recordAssignedSystem({ systemId: "s1", teamId: "t1" });
    expect(await s.listAssignedSystems(["s1", "s2"])).toEqual(["s1"]);
    await s.removeForSystem("s1");
    expect(await s.listAssignedSystems(["s1"])).toEqual([]);
  });

  it("migrates refs that differ in case to one link and one team binding", async () => {
    const link = (entityRef: string, systemId: string, ignored = false) => ({
      entityRef,
      systemId,
      ignored,
      location: "url:x",
    });
    await testDb.db
      .insert(schema.backstageEntityLinks)
      .values([
        link("component:default/PaymentsAPI", "s1", true),
        link("component:default/paymentsapi", "s1"),
        link("component:default/PaymentsAPI", "s2"),
        link("component:default/plain", "s1"),
      ]);
    const team = (teamId: string, groupRef: string, day: number) => ({
      teamId,
      groupRef,
      providerId: "p1",
      teamName: teamId,
      managedAt: new Date(Date.UTC(2026, 0, day)),
    });
    await testDb.db
      .insert(schema.backstageManagedTeams)
      .values([team("t2", "group:default/ops", 2), team("t1", "group:default/Ops", 1)]);

    const statements = readFileSync(path.join(FOLDER, "0005_burly_speedball.sql"), "utf8")
      .split("--> statement-breakpoint")
      .slice(2);
    expect(statements).toHaveLength(4);
    for (const statement of statements) await testDb.pool.query(statement);

    expect(await links()).toEqual([
      "component:default/paymentsapi s1 rejected",
      "component:default/paymentsapi s2",
      "component:default/plain s1",
    ]);
    const teams = await testDb.db.select().from(schema.backstageManagedTeams);
    expect(teams.map((row) => [row.teamId, row.groupRef])).toEqual([["t1", "group:default/ops"]]);
  });
});
