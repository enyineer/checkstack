/**
 * Integration test (real Postgres) for the follow engine's SQL.
 *
 * The router tests run the engine against a DB double that ignores WHERE
 * clauses, so they cannot prove the pair filters, the level-by-level parent
 * walk, or the one-time conversion of old subscriptions (claim row + upsert
 * that merges alert types into one follow). Only a real database can.
 *
 * Gated behind `CHECKSTACK_IT=1` (via `isIntegrationEnabled()`); the default
 * `bun run test` lane skips it. The connection comes from
 * `CHECKSTACK_IT_PG_URL`. See `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { eq } from "drizzle-orm";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { AlertTypeRecord, FollowSubject } from "@checkstack/notification-common";
import * as schema from "./schema";
import { computeFollowStates, persistAlertType, resolveFollowRecipients } from "./follow-engine";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const SYSTEM = "catalog.system";
const GROUP = "catalog.group";
const INCIDENT = "incident.incident";
const ALERTS = "incident.incidents";

const sys = (resourceKey: string) => ({ targetTypeId: SYSTEM, resourceKey });
const grp = (resourceKey: string) => ({ targetTypeId: GROUP, resourceKey });

describe.skipIf(!isIntegrationEnabled())("follow engine (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.db.insert(schema.notificationTargets).values([
      { targetTypeId: GROUP, ownerPlugin: "catalog", resourceKind: "Group", parentTargetTypeId: null },
      { targetTypeId: SYSTEM, ownerPlugin: "catalog", resourceKind: "System", parentTargetTypeId: GROUP },
      { targetTypeId: INCIDENT, ownerPlugin: "incident", resourceKind: "Incident", parentTargetTypeId: SYSTEM },
    ]);
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  describe("resolveFollowRecipients", () => {
    beforeEach(async () => {
      await testDb.db.delete(schema.notificationFollows);
      await testDb.db.delete(schema.notificationResourceParents);
      // system-1 and system-2 are in group-1; system-3 is in no group.
      await testDb.db.insert(schema.notificationResourceParents).values([
        { childTargetTypeId: SYSTEM, childResourceKey: "system-1", parentTargetTypeId: GROUP, parentResourceKey: "group-1" },
        { childTargetTypeId: SYSTEM, childResourceKey: "system-2", parentTargetTypeId: GROUP, parentResourceKey: "group-1" },
      ]);
    });

    const follow = async ({
      userId,
      ref,
      mode = "follow",
      alertTypeIds = null,
      minImportance = "info",
      environmentIds = null,
      includeUnscoped = true,
    }: {
      userId: string;
      ref: { targetTypeId: string; resourceKey: string };
      mode?: "follow" | "mute";
      alertTypeIds?: string[] | null;
      minImportance?: "info" | "warning" | "critical";
      environmentIds?: string[] | null;
      includeUnscoped?: boolean;
    }) => {
      await testDb.db.insert(schema.notificationFollows).values({
        userId,
        ...ref,
        mode,
        alertTypeIds,
        minImportance,
        environmentIds,
        includeUnscoped,
      });
    };

    const recipients = async ({
      about,
      importance = "info",
      excludeUserIds,
      environmentId,
      defaultUserIds,
    }: {
      about: FollowSubject[];
      importance?: "info" | "warning" | "critical";
      excludeUserIds?: string[];
      environmentId?: string | null;
      defaultUserIds?: string[];
    }) => {
      const reached = await resolveFollowRecipients({
        db: testDb.db,
        alertTypeId: ALERTS,
        about,
        importance,
        excludeUserIds,
        ...(environmentId === undefined ? {} : { environmentId }),
        ...(defaultUserIds ? { defaultUserIds } : {}),
      });
      return [...reached.keys()].toSorted();
    };

    it("an environment-narrowed follow covers only its environments (and env-less), never mutes", async () => {
      await follow({ userId: "prod-only", ref: sys("system-1"), environmentIds: ["prod"] });
      await follow({ userId: "prod-strict", ref: sys("system-1"), environmentIds: ["prod"], includeUnscoped: false });
      await follow({ userId: "everything-fan", ref: { targetTypeId: "notification.everything", resourceKey: "all" } });
      await follow({ userId: "everything-fan", ref: sys("system-1"), environmentIds: ["prod"] });
      expect(await recipients({ about: [sys("system-1")], environmentId: "prod" })).toEqual([
        "everything-fan",
        "prod-only",
        "prod-strict",
      ]);
      expect(await recipients({ about: [sys("system-1")], environmentId: "staging" })).toEqual([
        "everything-fan",
      ]);
      expect(await recipients({ about: [sys("system-1")], environmentId: null })).toEqual([
        "everything-fan",
        "prod-only",
      ]);
    });

    it("follow states explain, per environment, what still reaches you through a broader follow", async () => {
      await follow({ userId: "u", ref: { targetTypeId: "notification.everything", resourceKey: "all" } });
      await follow({ userId: "u", ref: sys("system-1"), environmentIds: ["prod"] });
      const [state] = await computeFollowStates({
        db: testDb.db,
        userId: "u",
        items: [{ ...sys("system-1"), environmentIds: ["prod", "staging"] }],
        alertTypes: [
          {
            alertTypeId: ALERTS,
            ownerPlugin: "incident",
            localId: "incidents",
            title: "Incidents",
            description: "",
            aboutTargetTypeIds: [INCIDENT],
            followableOn: [INCIDENT, SYSTEM, GROUP],
          },
        ],
      });
      expect(state?.direct?.environmentIds).toEqual(["prod"]);
      const staging = state?.inheritedByEnvironment?.find((e) => e.environmentId === "staging");
      expect(staging?.alertTypes[0]).toMatchObject({
        state: "following",
        via: { targetTypeId: "notification.everything", label: "Everything" },
      });
      expect(state?.inheritedByEnvironment?.map((e) => e.environmentId)).toEqual(["prod", "staging", null]);
    });

    it("default followers get it without a follow, but their mute still wins", async () => {
      await follow({ userId: "admin-muted", ref: sys("system-1"), mode: "mute" });
      expect(
        await recipients({ about: [sys("system-1")], defaultUserIds: ["admin-new", "admin-muted"] }),
      ).toEqual(["admin-new"]);
    });

    it("reaches a group follower through a stored group -> system edge", async () => {
      await follow({ userId: "group-fan", ref: grp("group-1") });
      await follow({ userId: "other-group-fan", ref: grp("group-2") });
      expect(await recipients({ about: [sys("system-1")] })).toEqual(["group-fan"]);
      // A system outside the group does not reach the group follower.
      expect(await recipients({ about: [sys("system-3")] })).toEqual([]);
    });

    it("walks inline parents of an incident, then the stored edges above them", async () => {
      await follow({ userId: "group-fan", ref: grp("group-1") });
      await follow({ userId: "system-3-fan", ref: sys("system-3") });
      const incident: FollowSubject = {
        targetTypeId: INCIDENT,
        resourceKey: "inc-1",
        parents: [sys("system-1")],
      };
      expect(await recipients({ about: [incident] })).toEqual(["group-fan"]);
      // A follow on the incident itself reaches its follower too.
      await follow({ userId: "incident-fan", ref: { targetTypeId: INCIDENT, resourceKey: "inc-1" } });
      expect(await recipients({ about: [incident] })).toEqual(["group-fan", "incident-fan"]);
    });

    it("a mute on a child blocks only paths through that child", async () => {
      await follow({ userId: "muter", ref: grp("group-1") });
      await follow({ userId: "muter", ref: sys("system-1"), mode: "mute" });
      expect(await recipients({ about: [sys("system-1")] })).toEqual([]);
      expect(await recipients({ about: [sys("system-2")] })).toEqual(["muter"]);
      // An incident on both systems still reaches them through system-2.
      expect(
        await recipients({
          about: [
            { targetTypeId: INCIDENT, resourceKey: "inc-2", parents: [sys("system-1"), sys("system-2")] },
          ],
        }),
      ).toEqual(["muter"]);
    });

    it("applies the importance floor of the nearest follow", async () => {
      await follow({ userId: "critical-only", ref: sys("system-1"), minImportance: "critical" });
      await follow({ userId: "everything-fan", ref: { targetTypeId: "notification.everything", resourceKey: "all" } });
      expect(await recipients({ about: [sys("system-1")], importance: "warning" })).toEqual([
        "everything-fan",
      ]);
      expect(await recipients({ about: [sys("system-1")], importance: "critical" })).toEqual([
        "critical-only",
        "everything-fan",
      ]);
    });

    it("ignores follows for other alert types and honours excludeUserIds", async () => {
      await follow({ userId: "other-alerts", ref: sys("system-1"), alertTypeIds: ["health.status"] });
      await follow({ userId: "these-alerts", ref: sys("system-1"), alertTypeIds: [ALERTS] });
      await follow({ userId: "excluded", ref: sys("system-1") });
      expect(
        await recipients({ about: [sys("system-1")], excludeUserIds: ["excluded"] }),
      ).toEqual(["these-alerts"]);
    });
  });

  describe("persistAlertType (one-time conversion of old subscriptions)", () => {
    const seedSpec = async ({
      specId,
      targetTypeId,
      subscriptions,
    }: {
      specId: string;
      targetTypeId: string;
      subscriptions: Array<{ userId: string; resourceKey: string }>;
    }) => {
      const [ownerPlugin, localId] = specId.split(".");
      await testDb.db.insert(schema.subscriptionSpecs).values({
        specId,
        ownerPlugin: ownerPlugin ?? "",
        localId: localId ?? "",
        targetTypeId,
        displayTitle: specId,
        displayDescription: "",
      });
      const groupIds = [...new Set(subscriptions.map((s) => `${specId}.${s.resourceKey}`))];
      if (groupIds.length === 0) return;
      await testDb.db.insert(schema.notificationGroups).values(
        groupIds.map((id) => ({ id, name: id, description: "", ownerPlugin: ownerPlugin ?? "" })),
      );
      await testDb.db.insert(schema.notificationSubscriptions).values(
        subscriptions.map((s) => ({ userId: s.userId, groupId: `${specId}.${s.resourceKey}` })),
      );
    };

    const record = (overrides: Partial<AlertTypeRecord> & Pick<AlertTypeRecord, "alertTypeId" | "ownerPlugin" | "localId">): AlertTypeRecord => ({
      title: overrides.localId,
      description: "",
      aboutTargetTypeIds: [INCIDENT],
      ...overrides,
    });

    const followsOf = async (userId: string) =>
      (
        await testDb.db
          .select()
          .from(schema.notificationFollows)
          .where(eq(schema.notificationFollows.userId, userId))
      ).toSorted((a, b) => a.resourceKey.localeCompare(b.resourceKey));

    it("turns subscribers of each replaced spec into followers exactly once", async () => {
      await seedSpec({
        specId: "conv.system",
        targetTypeId: SYSTEM,
        subscriptions: [
          { userId: "conv-u1", resourceKey: "sys-a" },
          { userId: "conv-u2", resourceKey: "sys-b" },
        ],
      });
      await seedSpec({
        specId: "conv.group",
        targetTypeId: GROUP,
        subscriptions: [{ userId: "conv-u1", resourceKey: "grp-1" }],
      });
      const alertType = record({
        alertTypeId: "conv.incidents",
        ownerPlugin: "conv",
        localId: "incidents",
        replacesSpecLocalIds: ["system", "group"],
      });

      const first = await persistAlertType({ db: testDb.db, record: alertType });
      expect(first.migratedFollows).toBe(3);

      const u1 = await followsOf("conv-u1");
      expect(u1.map((f) => [f.targetTypeId, f.resourceKey, f.mode, f.alertTypeIds, f.minImportance])).toEqual([
        [SYSTEM, "sys-a", "follow", ["conv.incidents"], "info"],
        [GROUP, "grp-1", "follow", ["conv.incidents"], "info"],
      ].toSorted((a, b) => String(a[1]).localeCompare(String(b[1]))));
      expect((await followsOf("conv-u2")).map((f) => f.resourceKey)).toEqual(["sys-b"]);

      // A user who unfollows after the conversion is not re-followed.
      await testDb.db
        .delete(schema.notificationFollows)
        .where(eq(schema.notificationFollows.userId, "conv-u2"));
      const second = await persistAlertType({ db: testDb.db, record: alertType });
      expect(second.migratedFollows).toBe(0);
      expect(await followsOf("conv-u2")).toEqual([]);
      expect(await followsOf("conv-u1")).toHaveLength(2);

      const claims = await testDb.db
        .select()
        .from(schema.followMigrations)
        .where(eq(schema.followMigrations.alertTypeId, "conv.incidents"));
      expect(
        claims.map((c) => [c.legacySpecId, c.migratedFollows]).toSorted(),
      ).toEqual([
        ["conv.group", 1],
        ["conv.system", 2],
      ]);
    });

    it("converts every alert type when all of them start at once, on several pods", async () => {
      // The boot persists all alert types in parallel, and each converts into
      // the SAME follow rows. In opposite row order that deadlocked, and the
      // alert type Postgres aborted lost its followers.
      const names = ["health", "anomalies", "maintenance", "incidents"];
      const users = Array.from({ length: 40 }, (_, i) => `par-u${i}`);
      for (const [index, name] of names.entries()) {
        const subscriptions = users.flatMap((userId) =>
          ["s1", "s2", "s3"].map((resourceKey) => ({ userId, resourceKey })),
        );
        await seedSpec({
          specId: `par${name}.system`,
          targetTypeId: SYSTEM,
          subscriptions: index % 2 === 0 ? subscriptions : subscriptions.toReversed(),
        });
      }
      const start = () =>
        names.map((name) =>
          persistAlertType({
            db: testDb.db,
            record: record({
              alertTypeId: `par${name}.alerts`,
              ownerPlugin: `par${name}`,
              localId: "alerts",
              aboutTargetTypeIds: [SYSTEM],
              replacesSpecLocalIds: ["system"],
            }),
          }),
        );
      const results = await Promise.all([...start(), ...start()]);
      expect(results.map((r) => r.migratedFollows).toSorted((a, b) => a - b)).toEqual([
        0, 0, 0, 0, 120, 120, 120, 120,
      ]);
      const follows = await followsOf("par-u7");
      expect(follows.map((f) => f.resourceKey)).toEqual(["s1", "s2", "s3"]);
      for (const follow of follows) {
        expect(follow.alertTypeIds?.toSorted()).toEqual(names.map((name) => `par${name}.alerts`).toSorted());
      }
    });

    it("merges alert types from several replaced specs into one follow row", async () => {
      await seedSpec({
        specId: "merge.down",
        targetTypeId: SYSTEM,
        subscriptions: [
          { userId: "merge-u1", resourceKey: "sys-1" },
          { userId: "merge-all", resourceKey: "sys-1" },
        ],
      });
      await seedSpec({
        specId: "merge.up",
        targetTypeId: SYSTEM,
        subscriptions: [{ userId: "merge-u1", resourceKey: "sys-1" }],
      });
      // merge-all already follows sys-1 for every alert type: stays "all".
      await testDb.db.insert(schema.notificationFollows).values({
        userId: "merge-all",
        targetTypeId: SYSTEM,
        resourceKey: "sys-1",
        mode: "follow",
        alertTypeIds: null,
      });

      await persistAlertType({
        db: testDb.db,
        record: record({ alertTypeId: "merge.down-alerts", ownerPlugin: "merge", localId: "down-alerts", aboutTargetTypeIds: [SYSTEM], replacesSpecLocalIds: ["down"] }),
      });
      await persistAlertType({
        db: testDb.db,
        record: record({ alertTypeId: "merge.up-alerts", ownerPlugin: "merge", localId: "up-alerts", aboutTargetTypeIds: [SYSTEM], replacesSpecLocalIds: ["up"] }),
      });

      const u1 = await followsOf("merge-u1");
      expect(u1).toHaveLength(1);
      expect(u1[0]?.alertTypeIds).toEqual(["merge.down-alerts", "merge.up-alerts"]);
      const all = await followsOf("merge-all");
      expect(all).toHaveLength(1);
      expect(all[0]?.alertTypeIds).toBeNull();
    });

    it("matches the spec prefix exactly (an underscore is not a wildcard)", async () => {
      await seedSpec({
        specId: "lk.a_b",
        targetTypeId: SYSTEM,
        subscriptions: [{ userId: "lk-right", resourceKey: "sys-1" }],
      });
      await seedSpec({
        specId: "lk.aXb",
        targetTypeId: SYSTEM,
        subscriptions: [{ userId: "lk-other", resourceKey: "sys-1" }],
      });
      const result = await persistAlertType({
        db: testDb.db,
        record: record({ alertTypeId: "lk.alerts", ownerPlugin: "lk", localId: "alerts", aboutTargetTypeIds: [SYSTEM], replacesSpecLocalIds: ["a_b"] }),
      });
      expect(result.migratedFollows).toBe(1);
      expect(await followsOf("lk-right")).toHaveLength(1);
      expect(await followsOf("lk-other")).toEqual([]);
    });

    it("never widens an existing mute", async () => {
      await seedSpec({
        specId: "mute.system",
        targetTypeId: SYSTEM,
        subscriptions: [{ userId: "mute-u1", resourceKey: "sys-1" }],
      });
      await testDb.db.insert(schema.notificationFollows).values({
        userId: "mute-u1",
        targetTypeId: SYSTEM,
        resourceKey: "sys-1",
        mode: "mute",
        alertTypeIds: ["other.alerts"],
      });
      await persistAlertType({
        db: testDb.db,
        record: record({ alertTypeId: "mute.alerts", ownerPlugin: "mute", localId: "alerts", aboutTargetTypeIds: [SYSTEM], replacesSpecLocalIds: ["system"] }),
      });
      const [row] = await followsOf("mute-u1");
      expect(row?.mode).toBe("mute");
      expect(row?.alertTypeIds).toEqual(["other.alerts"]);
    });

    it("converts many specs with the same follows at once without a deadlock", async () => {
      // Every alert type of a start is stored at once, and each spec lists its
      // subscribers in its own order.
      const people = Array.from({ length: 40 }, (_, i) => ({
        userId: `lock-u${i}`,
        resourceKey: "sys-1",
      }));
      const ids = Array.from({ length: 6 }, (_, i) => `lock.spec${i}`);
      for (const [i, specId] of ids.entries()) {
        await seedSpec({
          specId,
          targetTypeId: SYSTEM,
          subscriptions: i % 2 === 0 ? people : people.toReversed(),
        });
      }
      await Promise.all(
        ids.map((specId, i) =>
          persistAlertType({
            db: testDb.db,
            record: record({
              alertTypeId: `lock.type${i}`,
              ownerPlugin: "lock",
              localId: `type${i}`,
              aboutTargetTypeIds: [SYSTEM],
              replacesSpecLocalIds: [`spec${i}`],
            }),
          }),
        ),
      );
      const [row] = await followsOf("lock-u7");
      expect(row?.alertTypeIds?.toSorted()).toEqual(ids.map((_, i) => `lock.type${i}`));
    }, 30_000);

    it("rejects an alert type about an unregistered target and stores nothing", async () => {
      await expect(
        persistAlertType({
          db: testDb.db,
          record: record({ alertTypeId: "ghost.alerts", ownerPlugin: "ghost", localId: "alerts", aboutTargetTypeIds: ["ghost.thing"] }),
        }),
      ).rejects.toThrow("ghost.thing");
      const rows = await testDb.db
        .select()
        .from(schema.alertTypes)
        .where(eq(schema.alertTypes.alertTypeId, "ghost.alerts"));
      expect(rows).toEqual([]);
    });
  });
});
