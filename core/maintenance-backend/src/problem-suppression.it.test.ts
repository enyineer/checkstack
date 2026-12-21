import { Versioned } from "@checkstack/common";
/**
 * Maintenance windows as a mute source of the problems platform, end to end
 * against REAL Postgres (the problems engine + the maintenance tables):
 *
 * | Situation                                               | Messages            |
 * | ------------------------------------------------------- | ------------------- |
 * | opens during a suppressing window, closes during it      | none, ever          |
 * | opens during the window, still open when it completes    | one "still-open"    |
 * | announced before the window, recovers during it          | opened, recovered   |
 * | a window without suppression                             | normal messages     |
 * | a window that has not started (scheduled)                | normal messages     |
 *
 * The window's change reaches the mute through the MAINTENANCE_UPDATED
 * broadcast wrapper, exactly as the router and the scheduler send it.
 *
 * Gated on CHECKSTACK_IT.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import type { SignalService } from "@checkstack/signal-common";
import { defineProblemKind, type ProblemMessage } from "@checkstack/problems-common";
import { fixtureSystemRead, fixtureSystemType, fixtureCondition } from "@checkstack/problems-common/testing";
import {
  createProblemsTestEnv,
  problemsMigrationsFolder,
  problemsSchema,
} from "@checkstack/problems-backend/testing";
import { MAINTENANCE_UPDATED } from "@checkstack/maintenance-common";
import * as schema from "./schema";
import { MaintenanceService } from "./service";
import { wireMaintenanceProblems, withMuteEnded } from "./problems";

const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const MIN = 60_000;

const checkKind = defineProblemKind({
  plugin: { pluginId: "fakehealth" },
  localId: "check",
  label: "Check failing",
  description: "A check fails.",
  icon: "HeartPulse",
  key: new Versioned({ version: 1, schema: z.object({ systemId: z.string(), checkId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({ failing: z.boolean() }) }),
  gate: { by: "resource", resourceType: fixtureSystemType, rule: fixtureSystemRead },
  gateId: (key) => key.systemId,
  systemId: (key) => key.systemId,
  recovery: { defaultMs: 2 * MIN },
});

let maintenanceDb: TestDb<typeof schema>;
let problemsDb: TestDb<typeof problemsSchema>;

const silentSignals: SignalService = {
  broadcast: async () => {},
  sendToUser: async () => {},
  sendToUsers: async () => {},
  sendToAuthorizedUsers: async () => {},
};

function setup() {
  const now = { value: new Date("2026-06-01T09:00:00Z") };
  const env = createProblemsTestEnv({ db: problemsDb.db, now });
  const service = new MaintenanceService(maintenanceDb.db);
  const signals = withMuteEnded({
    signalService: silentSignals,
    mute: wireMaintenanceProblems({
      muteSources: env.extensionPointsFor({ pluginId: "maintenance" }).muteSources,
      service,
    }),
    logger: { warn: () => {} },
  });
  const sent: ProblemMessage[] = [];
  const checks = env.extensionPointsFor({ pluginId: "fakehealth" }).kinds.register({ kind: checkKind,
    notify: async ({ message }) => {
      sent.push(message);
    },
  });
  const report = (condition: "bad" | "clear") =>
    checks.report({
      key: { systemId: "sys-1", checkId: "http" },
      ...fixtureCondition(condition),
      severity: "error",
      title: "HTTP check failing",
      evidence: { failing: condition === "bad" },
      observedAt: now.value,
    });
  const window = async ({
    id,
    status = "in_progress",
    suppress = true,
  }: {
    id: string;
    status?: "scheduled" | "in_progress";
    suppress?: boolean;
  }) => {
    await maintenanceDb.pool.query(
      `INSERT INTO maintenances (id, title, status, suppress_notifications, start_at, end_at)
       VALUES ($1, 'DB upgrade', $2, $3, now() + $4::interval, now() + $4::interval + interval '1 hour')`,
      // A scheduled window has not started yet: reads derive status from the clock.
      [id, status, suppress, status === "scheduled" ? "1 hour" : "0"],
    );
    await maintenanceDb.pool.query(
      `INSERT INTO maintenance_systems (maintenance_id, system_id) VALUES ($1, 'sys-1')`,
      [id],
    );
  };
  /** The window completes: the status write, then the broadcast the scheduler sends. */
  const complete = async (id: string) => {
    await maintenanceDb.pool.query(`UPDATE maintenances SET status = 'completed' WHERE id = $1`, [id]);
    await signals.broadcast({
      signal: MAINTENANCE_UPDATED,
      payload: {
        maintenanceId: id,
        systemIds: ["sys-1"],
        action: "updated",
      },
    });
    await env.drain();
  };
  return { env, sent, report, window, complete };
}

describe.skipIf(!isIntegrationEnabled())("maintenance windows mute problems (Postgres)", () => {
  beforeAll(async () => {
    maintenanceDb = await withTestDb({ schema, migrationsFolder });
    problemsDb = await withTestDb({ schema: problemsSchema, migrationsFolder: problemsMigrationsFolder });
  });
  afterAll(async () => {
    await maintenanceDb?.dispose();
    await problemsDb?.dispose();
  });
  beforeEach(async () => {
    await problemsDb.pool.query("TRUNCATE problems, problem_source_events CASCADE");
    await maintenanceDb.pool.query("TRUNCATE maintenances CASCADE");
  });

  it("opens and closes during a suppressing window: nothing, ever", async () => {
    const t = setup();
    await t.window({ id: "m1" });
    await t.report("bad");
    await t.report("clear");
    await t.env.advance(3 * MIN);
    await t.complete("m1");
    expect(t.sent).toEqual([]);
  });

  it("still open when the window completes: one still-open", async () => {
    const t = setup();
    await t.window({ id: "m1" });
    await t.report("bad");
    await t.complete("m1");
    await t.complete("m1"); // a repeated broadcast sends nothing more
    expect(t.sent).toEqual(["still-open"]);
  });

  it("announced before the window: the recovery during it is still sent", async () => {
    const t = setup();
    await t.report("bad");
    await t.env.drain();
    await t.window({ id: "m1" });
    await t.report("clear");
    await t.env.advance(3 * MIN);
    expect(t.sent).toEqual(["opened", "recovered"]);
  });

  it("a window without suppression, or one not started yet, mutes nothing", async () => {
    const t = setup();
    await t.window({ id: "m1", suppress: false });
    await t.window({ id: "m2", status: "scheduled" });
    await t.report("bad");
    await t.env.drain();
    expect(t.sent).toEqual(["opened"]);
  });
});
