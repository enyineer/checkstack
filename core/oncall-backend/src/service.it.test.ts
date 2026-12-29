/**
 * Integration test (real Postgres) for the OncallService query layer: the SQL
 * whose correctness is the risk (cascades, upserts, the participant lookup the
 * "My tasks" source relies on, the deleted-user cleanup).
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
import { computeScheduleSegments, type LayerInput } from "@checkstack/oncall-common";
import * as schema from "./schema";
import { AttachmentReferenceError, OncallService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const layer = (participants: string[], name = "Primary"): LayerInput => ({
  name,
  startDate: "2026-01-05",
  handoffTime: "09:00",
  rotationLength: 1,
  rotationUnit: "weeks",
  simultaneous: false,
  participants,
  restrictions: [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" }],
});

describe.skipIf(!isIntegrationEnabled())("OncallService", () => {
  let testDb: TestDb<typeof schema>;
  let service: OncallService;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    service = new OncallService(testDb.db);
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE schedules, escalation_policies, layer_participants, schedule_layers, schedule_overrides, escalation_levels, escalation_level_targets, attachments CASCADE`,
    );
  });

  it("stores a schedule with ordered layers, participants and restrictions", async () => {
    const { id } = await service.createSchedule({
      input: {
        name: "Platform",
        timeZone: "Europe/Berlin",
        providerId: "oncall.native",
        layers: [layer(["a", "b", "c"]), layer(["z"], "Backup")],
      },
    });
    const layers = await service.listLayers({ scheduleId: id });
    expect(layers.map((l) => [l.position, l.name, l.participants])).toEqual([
      [0, "Primary", ["a", "b", "c"]],
      [1, "Backup", ["z"]],
    ]);
    expect(layers[0]!.restrictions).toEqual([
      { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" },
    ]);
  });

  it("replacing the layers keeps the schedule and drops the old ones", async () => {
    const { id } = await service.createSchedule({
      input: {
        name: "P",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [layer(["a"])],
      },
    });
    await service.updateSchedule({
      input: { id, layers: [layer(["b"], "New")] },
    });
    const layers = await service.listLayers({ scheduleId: id });
    expect(layers.map((l) => [l.name, l.participants])).toEqual([
      ["New", ["b"]],
    ]);
    const orphans = await testDb.pool.query(
      `SELECT 1 FROM layer_participants WHERE user_id = 'a'`,
    );
    expect(orphans.rowCount).toBe(0);
  });

  it("a mirrored schedule moves to another provider, connection and external schedule in one update", async () => {
    const { id } = await service.createSchedule({
      input: {
        name: "Mirror",
        timeZone: "UTC",
        providerId: "goalert",
        providerConfigRef: "conn-1",
        externalScheduleId: "g-1",
        layers: [],
      },
    });
    const before = await service.getScheduleRow({ id });
    await service.updateSchedule({
      input: {
        id,
        providerId: "pagerduty",
        providerConfigRef: "conn-9",
        externalScheduleId: "p-7",
      },
    });
    const after = await service.getScheduleRow({ id });
    expect(after).toMatchObject({
      providerId: "pagerduty",
      providerConfigRef: "conn-9",
      externalScheduleId: "p-7",
    });
    // The shifts cache key includes updatedAt: the edit must change it.
    expect(after!.updatedAt.getTime()).toBeGreaterThanOrEqual(
      before!.updatedAt.getTime(),
    );
    expect(after!.updatedAt.getTime() === before!.updatedAt.getTime()).toBe(
      false,
    );
  });

  it("updating an unknown schedule returns nothing and changes nothing", async () => {
    expect(
      await service.updateSchedule({ input: { id: "nope", name: "x" } }),
    ).toBeUndefined();
  });

  it("deleting a schedule removes layers, overrides, attachments and the escalation targets naming it", async () => {
    const { id } = await service.createSchedule({
      input: {
        name: "P",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [layer(["a"])],
      },
    });
    await service.addOverride({
      scheduleId: id,
      userId: "b",
      start: new Date("2026-01-06T00:00:00Z"),
      end: new Date("2026-01-07T00:00:00Z"),
    });
    const policy = await service.createPolicy({
      input: {
        name: "Pol",
        repeatCount: 0,
        levels: [
          {
            timeoutMinutes: 10,
            callFlowId: null,
            targets: [
              { kind: "schedule", id },
              { kind: "user", id: "boss" },
            ],
          },
        ],
      },
    });
    await service.setAttachment({
      targetKind: "system",
      targetId: "sys-1",
      scheduleId: id,
      policyId: policy.id,
    });

    expect(await service.deleteSchedule({ id })).toBe(true);

    const counts = await testDb.pool.query<{ table: string; n: number }>(`
      SELECT 'layers' AS table, count(*)::int AS n FROM schedule_layers
      UNION ALL SELECT 'participants', count(*)::int FROM layer_participants
      UNION ALL SELECT 'overrides', count(*)::int FROM schedule_overrides
      UNION ALL SELECT 'attachments', count(*)::int FROM attachments
    `);
    expect(counts.rows.every((r) => r.n === 0)).toBe(true);
    // The policy and its other target survive; only the dangling one is gone.
    const reloaded = await service.getPolicy({ id: policy.id });
    expect(reloaded?.levels[0]?.targets).toEqual([
      { kind: "user", id: "boss" },
    ]);
  });

  it("an attachment per target: setting again replaces it", async () => {
    const a = await service.createSchedule({
      input: {
        name: "A",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [],
      },
    });
    const b = await service.createSchedule({
      input: {
        name: "B",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [],
      },
    });
    await service.setAttachment({
      targetKind: "group",
      targetId: "g1",
      scheduleId: a.id,
      policyId: null,
    });
    await service.setAttachment({
      targetKind: "group",
      targetId: "g1",
      scheduleId: b.id,
      policyId: null,
    });
    const found = await service.listAttachmentsForTargets({
      targets: [{ kind: "group", id: "g1" }],
    });
    expect(found.map((x) => x.scheduleId)).toEqual([b.id]);
    // The same id on another kind is a different target.
    await service.setAttachment({
      targetKind: "team",
      targetId: "g1",
      scheduleId: a.id,
      policyId: null,
    });
    const both = await service.listAttachmentsForTargets({
      targets: [
        { kind: "group", id: "g1" },
        { kind: "team", id: "g1" },
      ],
    });
    expect(both).toHaveLength(2);
  });

  it("attaching an unknown schedule or policy is refused with a typed error", async () => {
    await expect(
      service.setAttachment({
        targetKind: "system",
        targetId: "s",
        scheduleId: "missing",
        policyId: null,
      }),
    ).rejects.toBeInstanceOf(AttachmentReferenceError);
    const { id } = await service.createSchedule({
      input: {
        name: "A",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [],
      },
    });
    await expect(
      service.setAttachment({
        targetKind: "system",
        targetId: "s",
        scheduleId: id,
        policyId: "missing",
      }),
    ).rejects.toMatchObject({ reference: "policy" });
  });

  it("deleting a policy keeps its attachments and clears the policy", async () => {
    const s = await service.createSchedule({
      input: {
        name: "A",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [],
      },
    });
    const p = await service.createPolicy({
      input: {
        name: "P",
        repeatCount: 0,
        levels: [
          {
            timeoutMinutes: 5,
            callFlowId: null,
            targets: [{ kind: "schedule", id: s.id }],
          },
        ],
      },
    });
    await service.setAttachment({
      targetKind: "system",
      targetId: "sys",
      scheduleId: s.id,
      policyId: p.id,
    });
    await service.deletePolicy({ id: p.id });
    const [attachment] = await service.listAttachmentsForTargets({
      targets: [{ kind: "system", id: "sys" }],
    });
    expect(attachment).toMatchObject({ scheduleId: s.id, policyId: null });
  });

  it("finds the native schedules a user takes part in, through layers and live overrides", async () => {
    const withLayer = await service.createSchedule({
      input: {
        name: "L",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [layer(["alice"])],
      },
    });
    const withOverride = await service.createSchedule({
      input: {
        name: "O",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [layer(["bob"])],
      },
    });
    const unrelated = await service.createSchedule({
      input: {
        name: "U",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [layer(["carol"])],
      },
    });
    await service.addOverride({
      scheduleId: withOverride.id,
      userId: "alice",
      start: new Date("2026-01-10T00:00:00Z"),
      end: new Date("2026-01-11T00:00:00Z"),
    });
    const since = new Date("2026-01-09T00:00:00Z");
    expect(
      (
        await service.listNativeScheduleIdsOfUser({ userId: "alice", since })
      ).toSorted(),
    ).toEqual([withLayer.id, withOverride.id].toSorted());
    // An override that already ended no longer counts.
    expect(
      await service.listNativeScheduleIdsOfUser({
        userId: "alice",
        since: new Date("2026-01-12T00:00:00Z"),
      }),
    ).toEqual([withLayer.id]);
    expect(
      await service.listNativeScheduleIdsOfUser({ userId: "nobody", since }),
    ).toEqual([]);
    expect(unrelated.id).toBeTruthy();
  });

  it("only loads overrides that touch the asked window", async () => {
    const { id } = await service.createSchedule({
      input: {
        name: "P",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [],
      },
    });
    const add = (start: string, end: string) =>
      service.addOverride({
        scheduleId: id,
        userId: "u",
        start: new Date(start),
        end: new Date(end),
      });
    await add("2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"); // before
    await add("2026-01-10T00:00:00Z", "2026-01-12T00:00:00Z"); // inside
    await add("2026-02-01T00:00:00Z", "2026-02-02T00:00:00Z"); // after
    const data = (
      await service.loadNativeData({
        schedules: [{ id, timeZone: "UTC" }],
        from: new Date("2026-01-09T00:00:00Z"),
        to: new Date("2026-01-20T00:00:00Z"),
      })
    ).get(id);
    expect(data!.overrides).toHaveLength(1);
  });

  it("a deleted user leaves no rotation slot, override or escalation target", async () => {
    const { id } = await service.createSchedule({
      input: {
        name: "P",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [layer(["gone", "stays"])],
      },
    });
    await service.addOverride({
      scheduleId: id,
      userId: "gone",
      start: new Date("2026-01-01T00:00:00Z"),
      end: new Date("2026-01-02T00:00:00Z"),
    });
    const p = await service.createPolicy({
      input: {
        name: "Pol",
        repeatCount: 0,
        levels: [
          {
            timeoutMinutes: 5,
            callFlowId: null,
            targets: [
              { kind: "user", id: "gone" },
              { kind: "user", id: "stays" },
            ],
          },
        ],
      },
    });
    await service.removeUserEverywhere({ userId: "gone" });
    expect(
      (await service.listLayers({ scheduleId: id }))[0]!.participants,
    ).toEqual(["stays"]);
    expect(
      await service.listOverrides({ scheduleId: id, since: new Date(0) }),
    ).toEqual([]);
    expect((await service.getPolicy({ id: p.id }))!.levels[0]!.targets).toEqual(
      [{ kind: "user", id: "stays" }],
    );
  });

  it("a deleted user does not move the running shift of the others", async () => {
    const at = new Date("2026-02-11T12:00:00Z");
    const { id } = await service.createSchedule({
      input: {
        name: "P",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [
          { ...layer(["a", "b", "c", "d"], "Days"), restrictions: [] },
          layer(["d"], "Nights"),
        ],
      },
    });
    const result = await service.removeUserEverywhere({ userId: "d", at });
    expect(result.rotations.toSorted((x, y) => x.layerName.localeCompare(y.layerName))).toEqual([
      { scheduleId: id, scheduleName: "P", layerName: "Days", empty: false },
      { scheduleId: id, scheduleName: "P", layerName: "Nights", empty: true },
    ]);
    const layers = await service.listLayers({ scheduleId: id });
    const [segment] = computeScheduleSegments({
      layers,
      overrides: [],
      timeZone: "UTC",
      from: at,
      to: new Date(at.getTime() + 60_000),
    }).final;
    expect(segment?.userIds).toEqual(["b"]);
  });

  it("a deleted team is on no escalation step anymore, and the empty steps are named", async () => {
    const team = { kind: "team" as const, id: "t1" };
    const { id } = await service.createPolicy({
      input: {
        name: "Pol",
        repeatCount: 0,
        levels: [
          { timeoutMinutes: 5, callFlowId: null, targets: [team, { kind: "user", id: "u" }] },
          { timeoutMinutes: 5, callFlowId: null, targets: [team] },
        ],
      },
    });
    expect(await service.policyTeamIds()).toContain("t1");
    let announced = 0;
    const onWritten = async () => {
      announced += 1;
    };
    const result = await service.removeTeamFromPolicies({ teamId: "t1", onWritten });
    expect(result.policies).toEqual([{ policyId: id, policyName: "Pol", emptySteps: [2] }]);
    const policy = await service.getPolicy({ id });
    expect(policy?.levels.map((l) => l.targets)).toEqual([[{ kind: "user", id: "u" }], []]);
    await service.removeTeamFromPolicies({ teamId: "t1", onWritten });
    expect(announced).toBe(1);
    expect(await service.policyTeamIds()).not.toContain("t1");
  });

  it("finds an override that just started when the server runs in another time zone", async () => {
    const { id } = await service.createSchedule({
      input: { name: "P", timeZone: "UTC", providerId: "oncall.native", layers: [] },
    });
    const now = new Date();
    await service.addOverride({
      scheduleId: id,
      userId: "u",
      start: new Date(now.getTime() - 3_600_000),
      end: new Date(now.getTime() + 3_600_000),
    });
    const before = process.env.TZ;
    try {
      for (const zone of ["America/New_York", "Asia/Tokyo"]) {
        process.env.TZ = zone;
        const data = await service.loadNativeData({
          schedules: [{ id, timeZone: "UTC" }],
          from: now,
          to: new Date(now.getTime() + 60_000),
        });
        expect(data.get(id)?.overrides).toHaveLength(1);
      }
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it("lists schedules with a read scope applied in SQL (counts and rows agree)", async () => {
    const a = await service.createSchedule({
      input: {
        name: "A",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [layer(["x"]), layer(["y"], "2")],
      },
    });
    await service.createSchedule({
      input: {
        name: "B",
        timeZone: "UTC",
        providerId: "oncall.native",
        layers: [],
      },
    });
    const { eq } = await import("drizzle-orm");
    const scoped = await service.listSchedules({
      scope: eq(schema.schedules.id, a.id),
    });
    expect(scoped.map((s) => [s.name, s.layerCount])).toEqual([["A", 2]]);
    const all = await service.listSchedules({ scope: undefined });
    expect(all.map((s) => [s.name, s.layerCount])).toEqual([
      ["A", 2],
      ["B", 0],
    ]);
  });
});
