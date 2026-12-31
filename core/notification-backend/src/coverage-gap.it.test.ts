/**
 * The "without alert route" coverage gap against a REAL Postgres. A system has
 * a route when an explicit follow (a person's, or a team's with a working
 * channel) covers it directly, through a group above it (any depth) or through
 * "everything"; mutes and teams without a verified, enabled channel do not.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import {
  createNoAlertRouteCoverageGap,
  listResourceIdsWithoutAlertRoute,
  ROUTE_QUERY_BATCH,
} from "./coverage-gap";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const SYSTEM = "t.system";
const GROUP = "t.group";
const EVERYTHING = ["notification.everything", "all"] as const;

describe.skipIf(!isIntegrationEnabled())("no-alert-route coverage gap (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  const query = (text: string, params: unknown[] = []) => testDb.pool.query(text, params);

  const follow = ({ user, ref, mode = "follow" }: { user: string; ref: readonly [string, string]; mode?: "follow" | "mute" }) =>
    query(
      `INSERT INTO notification_follows (user_id, target_type_id, resource_key, mode) VALUES ($1, $2, $3, $4)`,
      [user, ref[0], ref[1], mode],
    );
  const teamFollow = ({ team, ref }: { team: string; ref: readonly [string, string] }) =>
    query(
      `INSERT INTO notification_team_follows (team_id, target_type_id, resource_key, mode, created_by) VALUES ($1, $2, $3, 'follow', 'u')`,
      [team, ref[0], ref[1]],
    );
  const teamChannel = ({ team, enabled = true, verified = true }: { team: string; enabled?: boolean; verified?: boolean }) =>
    query(
      `INSERT INTO notification_team_channels (team_id, strategy_qualified_id, name, address, enabled, verified_at, created_by)
       VALUES ($1, 'x.y', 'chan', '{"version":1,"data":{}}'::jsonb, $2, $3, 'u')`,
      [team, enabled, verified ? new Date() : null],
    );
  const parent = ({ child, parentRef, childType = SYSTEM }: { child: string; parentRef: readonly [string, string]; childType?: string }) =>
    query(
      `INSERT INTO notification_resource_parents (child_target_type_id, child_resource_key, parent_target_type_id, parent_resource_key) VALUES ($1, $2, $3, $4)`,
      [childType, child, parentRef[0], parentRef[1]],
    );
  const missing = (ids: string[]) => listResourceIdsWithoutAlertRoute({ db: testDb.db, resourceIds: ids });

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await query(
      "TRUNCATE notification_follows, notification_team_follows, notification_team_channels, notification_resource_parents CASCADE",
    );
  });

  it("with no follows at all, every system is without a route", async () => {
    expect(await missing(["s1", "s2"])).toEqual(["s1", "s2"]);
  });

  it("a person's follow routes that system only, and a mute does not count", async () => {
    await follow({ user: "u1", ref: [SYSTEM, "s1"] });
    await follow({ user: "u2", ref: [SYSTEM, "s2"], mode: "mute" });
    expect(await missing(["s1", "s2", "s3"])).toEqual(["s2", "s3"]);
  });

  it("a follow of a group routes its systems, through any depth of groups", async () => {
    await parent({ child: "s1", parentRef: [GROUP, "g1"] });
    await parent({ child: "s2", parentRef: [GROUP, "g2"] });
    await parent({ child: "g2", parentRef: [GROUP, "g3"], childType: GROUP });
    await parent({ child: "s3", parentRef: [GROUP, "g4"] });
    await follow({ user: "u1", ref: [GROUP, "g1"] });
    await follow({ user: "u1", ref: [GROUP, "g3"] });
    expect(await missing(["s1", "s2", "s3", "s4"])).toEqual(["s3", "s4"]);
  });

  it("survives a cycle in the group edges", async () => {
    await parent({ child: "g1", parentRef: [GROUP, "g2"], childType: GROUP });
    await parent({ child: "g2", parentRef: [GROUP, "g1"], childType: GROUP });
    await parent({ child: "s1", parentRef: [GROUP, "g1"] });
    expect(await missing(["s1"])).toEqual(["s1"]);
    await follow({ user: "u1", ref: [GROUP, "g2"] });
    expect(await missing(["s1"])).toEqual([]);
  });

  it("a team follow routes only when the team has a verified, enabled channel", async () => {
    await teamFollow({ team: "tA", ref: [SYSTEM, "s1"] });
    await teamFollow({ team: "tB", ref: [SYSTEM, "s2"] });
    await teamFollow({ team: "tC", ref: [SYSTEM, "s3"] });
    await teamFollow({ team: "tD", ref: [SYSTEM, "s4"] });
    await teamChannel({ team: "tA" });
    await teamChannel({ team: "tB", verified: false });
    await teamChannel({ team: "tC", enabled: false });
    expect(await missing(["s1", "s2", "s3", "s4"])).toEqual(["s2", "s3", "s4"]);
  });

  it("following everything (a person, or a team with a working channel) routes every system", async () => {
    await follow({ user: "u1", ref: EVERYTHING });
    expect(await missing(["s1", "s2"])).toEqual([]);
    await query("TRUNCATE notification_follows");
    await teamFollow({ team: "tA", ref: EVERYTHING });
    expect(await missing(["s1"])).toEqual(["s1"]);
    await teamChannel({ team: "tA" });
    expect(await missing(["s1"])).toEqual([]);
    // A mute of everything does not route anything.
    await query("TRUNCATE notification_team_follows");
    await follow({ user: "u1", ref: EVERYTHING, mode: "mute" });
    expect(await missing(["s1"])).toEqual(["s1"]);
  });

  it("is a gap-contribution of triage: counts only the given systems and links the routing settings page", async () => {
    await follow({ user: "u1", ref: [SYSTEM, "s1"] });
    const gap = createNoAlertRouteCoverageGap({ db: testDb.db });
    expect(gap.id).toBe("notification.no-alert-route");
    const principal = { type: "service", pluginId: "triage" } as const;
    const result = await gap.describe({ systemIds: ["s1", "s2", "s3"], principal });
    expect(result.systemIds).toHaveLength(2);
    expect((await gap.describe({ systemIds: [], principal })).systemIds).toEqual([]);
    // Systems outside the asked set are never counted.
    expect((await gap.describe({ systemIds: ["s1"], principal })).systemIds).toEqual([]);
  });

  it("handles more systems than one query batch", async () => {
    await follow({ user: "u1", ref: [SYSTEM, "bulk-0"] });
    const ids = Array.from({ length: ROUTE_QUERY_BATCH + 5 }, (_, i) => `bulk-${i}`);
    const result = await missing(ids);
    expect(result).toHaveLength(ids.length - 1);
    expect(result).not.toContain("bulk-0");
  });
});
