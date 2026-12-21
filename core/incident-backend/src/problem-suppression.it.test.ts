import { Versioned } from "@checkstack/common";
/**
 * "You hear the end of what you heard the start of": incident suppression as a
 * mute source of the problems platform, end to end against REAL Postgres (the
 * problems engine + the incident tables). One test per row of the spec table:
 *
 * | Situation                                                  | Messages              |
 * | ---------------------------------------------------------- | --------------------- |
 * | opens while a suppressing incident is active, closes later | none, ever            |
 * | flaps for hours during the incident, then incident resolved | one "still-open"      |
 * | announced before the incident, worsens/recovers during it  | opened, recovered     |
 * | muted problem closes during the incident                   | none                  |
 * | suppression switched off while still open                  | one "still-open"      |
 * | its system removed from the incident while still open      | one "still-open"      |
 * | another suppressing incident still covers it               | none                  |
 * | problem without a system                                   | never muted           |
 *
 * plus: a muted problem is linked to the incident and its lifecycle lands on
 * the incident timeline as INTERNAL updates, once per event.
 *
 * The old per-message check ("is a suppressing incident active right now?")
 * silenced each message on its own, so a check that flapped during an
 * incident sent its "recovered" whenever the incident happened to be resolved
 * and nothing about the open problem afterwards. That behaviour is gone.
 *
 * Gated on CHECKSTACK_IT.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import type { AdvisoryLockService } from "@checkstack/backend-api";
import { defineProblemKind, type ProblemMessage } from "@checkstack/problems-common";
import { fixtureSystemRead, fixtureSystemType, fixtureCondition } from "@checkstack/problems-common/testing";
import {
  createProblemsTestEnv,
  problemsMigrationsFolder,
  problemsSchema,
} from "@checkstack/problems-backend/testing";
import * as schema from "./schema";
import { IncidentService } from "./service";
import { wireIncidentProblems } from "./problems";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const MIN = 60_000;
const T0 = new Date("2026-06-01T09:00:00Z");

const noopAdvisoryLock: AdvisoryLockService = {
  tryAcquire: async () => null,
  withXactLock: async ({ fn }) => fn(),
};

/** A health-like kind (R = 2 min, so W = 1 h and S = 30 min). */
const checkKind = defineProblemKind({
  plugin: { pluginId: "fakehealth" },
  localId: "check",
  label: "Check failing",
  description: "A check fails.",
  icon: "HeartPulse",
  key: new Versioned({ version: 1, schema: z.object({ systemId: z.string().nullable(), checkId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({ failing: z.boolean() }) }),
  gate: { by: "resource", resourceType: fixtureSystemType, rule: fixtureSystemRead },
  gateId: (key) => key.systemId ?? key.checkId,
  systemId: (key) => key.systemId,
  recovery: { defaultMs: 2 * MIN },
});

let incidentDb: TestDb<typeof schema>;
let problemsDb: TestDb<typeof problemsSchema>;

function setup() {
  const now = { value: new Date(T0) };
  const env = createProblemsTestEnv({ db: problemsDb.db, now });
  const service = new IncidentService(incidentDb.db, noopAdvisoryLock);
  const timelineChanges: string[] = [];
  const { mute } = wireIncidentProblems({
    linkTypes: env.extensionPointsFor({ pluginId: "incident" }).linkTypes,
    muteSources: env.extensionPointsFor({ pluginId: "incident" }).muteSources,
    service,
    emitHook: undefined,
    onTimelineChanged: async ({ incidentId }) => {
      timelineChanges.push(incidentId);
    },
  });
  const sent: ProblemMessage[] = [];
  const checks = env.extensionPointsFor({ pluginId: "fakehealth" }).kinds.register({ kind: checkKind,
    notify: async ({ message }) => {
      sent.push(message);
    },
  });

  const report = async ({
    condition,
    severity = "error",
    systemId = "sys-1",
  }: {
    condition: "bad" | "clear";
    severity?: "warning" | "error" | "critical";
    systemId?: string | null;
  }) =>
    checks.report({
      key: { systemId, checkId: "http" },
      ...fixtureCondition(condition),
      severity,
      title: "HTTP check failing",
      evidence: { failing: condition === "bad" },
      observedAt: now.value,
    });

  const openIncident = async ({
    systemIds = ["sys-1"],
    suppress = true,
  }: { systemIds?: string[]; suppress?: boolean } = {}) =>
    service.createIncident({
      title: "Payments degraded",
      severity: "major",
      suppressNotifications: suppress,
      systemIds,
    });

  /** What the lifecycle-hook subscription does after every incident change. */
  const incidentChanged = async (incidentId: string) => {
    await mute.ended({ muteId: incidentId });
    await env.drain();
  };

  /** A check that fails for 2 min every 20 min, `cycles` times. */
  const flap = async (cycles: number) => {
    for (let i = 0; i < cycles; i++) {
      await report({ condition: "bad" });
      await env.advance(2 * MIN);
      await report({ condition: "clear" });
      await env.advance(18 * MIN);
    }
  };

  return { now, env, service, sent, report, openIncident, incidentChanged, flap, timelineChanges };
}

describe.skipIf(!isIntegrationEnabled())("incident suppression mutes problems (Postgres)", () => {
  beforeAll(async () => {
    incidentDb = await withTestDb({ schema, migrationsFolder });
    problemsDb = await withTestDb({
      schema: problemsSchema,
      migrationsFolder: problemsMigrationsFolder,
    });
  });
  afterAll(async () => {
    await incidentDb?.dispose();
    await problemsDb?.dispose();
  });
  beforeEach(async () => {
    await problemsDb.pool.query("TRUNCATE problems, problem_source_events CASCADE");
    await incidentDb.pool.query("TRUNCATE incidents CASCADE");
  });

  it("opens while a suppressing incident is active: silent for its whole life", async () => {
    const t = setup();
    const incident = await t.openIncident();
    await t.report({ condition: "bad" });
    await t.report({ condition: "bad", severity: "critical" }); // escalation: silent
    await t.report({ condition: "clear" });
    await t.env.advance(3 * MIN); // closed after R
    await t.env.drain();
    expect(t.sent).toEqual([]);
    // Resolving the incident later sends nothing: the problem is already closed.
    await t.service.resolveIncident(incident.id);
    await t.incidentChanged(incident.id);
    expect(t.sent).toEqual([]);
  });

  it("GUARD: a check flapping for hours during the incident sends nothing, then ONE still-open when the incident is resolved", async () => {
    const t = setup();
    const incident = await t.openIncident();
    await t.flap(12); // 4 h of a 2-min failure every 20 min
    await t.report({ condition: "bad" }); // failing when the incident is resolved
    expect(t.sent).toEqual([]);
    await t.service.resolveIncident(incident.id);
    await t.incidentChanged(incident.id);
    await t.incidentChanged(incident.id); // the hook delivered twice: still one message
    expect(t.sent).toEqual(["still-open"]);
    // From now on it is an announced problem: its recovery is heard once.
    await t.report({ condition: "clear" });
    await t.env.advance(31 * MIN); // flapping problems close after S (30 min)
    expect(t.sent).toEqual(["still-open", "recovered"]);
  });

  it("announced before the incident: escalations during it are silent, the recovery is sent once", async () => {
    const t = setup();
    await t.report({ condition: "bad" });
    await t.env.drain();
    expect(t.sent).toEqual(["opened"]);
    const incident = await t.openIncident();
    await t.report({ condition: "bad", severity: "critical" }); // silent while suppressed
    await t.report({ condition: "clear" });
    await t.env.advance(3 * MIN);
    expect(t.sent).toEqual(["opened", "recovered"]);
    await t.service.resolveIncident(incident.id);
    await t.incidentChanged(incident.id);
    expect(t.sent).toEqual(["opened", "recovered"]);
  });

  it("switching suppression off while it is still open sends one still-open", async () => {
    const t = setup();
    const incident = await t.openIncident();
    await t.report({ condition: "bad" });
    await t.service.updateIncident({ id: incident.id, suppressNotifications: false });
    await t.incidentChanged(incident.id);
    expect(t.sent).toEqual(["still-open"]);
  });

  it("removing its system from the incident sends one still-open; a system still covered stays silent", async () => {
    const t = setup();
    const incident = await t.openIncident({ systemIds: ["sys-1", "sys-2"] });
    await t.report({ condition: "bad", systemId: "sys-1" });
    await t.report({ condition: "bad", systemId: "sys-2" });
    await t.service.updateIncident({ id: incident.id, systemIds: ["sys-2"] });
    await t.incidentChanged(incident.id);
    expect(t.sent).toEqual(["still-open"]);
  });

  it("another suppressing incident still covering the system keeps it silent", async () => {
    const t = setup();
    const first = await t.openIncident();
    await t.report({ condition: "bad" });
    const second = await t.openIncident();
    await t.service.resolveIncident(first.id);
    await t.incidentChanged(first.id);
    expect(t.sent).toEqual([]);
    await t.service.resolveIncident(second.id);
    await t.incidentChanged(second.id);
    expect(t.sent).toEqual(["still-open"]);
  });

  it("an incident without suppression mutes nothing", async () => {
    const t = setup();
    await t.openIncident({ suppress: false });
    await t.report({ condition: "bad" });
    await t.env.drain();
    expect(t.sent).toEqual(["opened"]);
  });

  it("a problem without a system is never muted by an incident", async () => {
    const t = setup();
    await t.openIncident();
    await t.report({ condition: "bad", systemId: null });
    await t.env.drain();
    expect(t.sent).toEqual(["opened"]);
  });

  it("a deleted incident ends its mute through the sweep", async () => {
    const t = setup();
    const incident = await t.openIncident();
    await t.report({ condition: "bad" });
    await t.service.deleteIncident(incident.id);
    await t.env.sweepMutes();
    expect(t.sent).toEqual(["still-open"]);
  });

  it("a muted problem is linked to the incident and its lifecycle lands on the timeline as internal updates, once", async () => {
    const t = setup();
    const incident = await t.openIncident();
    await t.report({ condition: "bad" });
    await t.report({ condition: "clear" });
    await t.env.advance(3 * MIN);
    await t.env.drain(); // a second drain re-delivers nothing
    const links = await problemsDb.pool.query(
      "SELECT link_type_id, object_id, label FROM problem_links",
    );
    expect(links.rows).toEqual([
      {
        link_type_id: "incident.incident",
        object_id: incident.id,
        label: `INC-${incident.number} Payments degraded`,
      },
    ]);
    const updates = await incidentDb.pool.query(
      "SELECT message, visibility, status_change FROM incident_updates WHERE incident_id = $1 ORDER BY created_at",
      [incident.id],
    );
    expect(updates.rows.map((r) => r.visibility)).toEqual(["internal", "internal"]);
    expect(updates.rows.map((r) => r.status_change)).toEqual([null, null]);
    expect(updates.rows[0].message).toStartWith("Problem opened: [HTTP check failing](/problems/");
    expect(updates.rows[1].message).toStartWith("Problem recovered: [HTTP check failing]");
    // The incident's own status never moves because of a problem.
    const [row] = (
      await incidentDb.pool.query("SELECT status FROM incidents WHERE id = $1", [incident.id])
    ).rows;
    expect(row.status).toBe("investigating");
    expect(t.timelineChanges).toEqual([incident.id, incident.id]);
  });
});
