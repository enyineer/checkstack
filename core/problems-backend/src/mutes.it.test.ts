/**
 * Mute sources against a REAL Postgres: a mute that still covers a problem
 * keeps it silent, a mute handing over to another keeps it silent, the sweep
 * finds mutes that ended unreported, a failing source never unmutes, and a
 * source with a link type links the problem in the same commit (so the link
 * hook sees "opened").
 *
 * Gated on CHECKSTACK_IT (shared compose Postgres).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import { EMPTY_READ_SCOPE } from "@checkstack/common";
import {
  defineProblemLinkType,
  type ProblemEventType,
  type ProblemMessage,
} from "@checkstack/problems-common";
import {
  fixtureHealthKind,
  fixtureSystemRead,
  fixtureSystemType, fixtureStory } from "@checkstack/problems-common/testing";
import * as schema from "./schema";
import { createProblemsRegistry } from "./registry";
import { createProblemsService } from "./service";
import { createProblemStore, type ProblemsDb } from "./store";
import { createOutboxStore, dispatchOutbox } from "./outbox";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const MIN = 60_000;

let testDb: TestDb<typeof schema>;
let db: ProblemsDb;
let pool: TestDb<typeof schema>["pool"];

const fakeIncidents = { pluginId: "fakeincident" };
const fakeIncidentLink = defineProblemLinkType({
  plugin: fakeIncidents,
  localId: "incident",
  label: "Incident",
  gate: { by: "resource", resourceType: fixtureSystemType, rule: fixtureSystemRead },
  href: (id) => `/incidents/${id}`,
});

function setup({ now }: { now: { value: Date } }) {
  const registry = createProblemsRegistry();
  const service = createProblemsService({ registry });
  const sent: ProblemMessage[] = [];
  const linkEvents: Array<{ objectId: string; eventType: ProblemEventType }> = [];
  registry.addKind({
    kind: fixtureHealthKind,
    pluginId: fixtureHealthKind.ownerPluginId,
    registration: {
      notify: async ({ message }) => {
        sent.push(message);
      },
    },
  });
  const health = service.kindHandle(fixtureHealthKind, {});

  registry.addLinkType({
    linkType: fakeIncidentLink,
    pluginId: fakeIncidents.pluginId,
    registration: {
      onProblemEvent: async ({ objectId, eventType }) => {
        linkEvents.push({ objectId, eventType });
      },
    },
  });

  // Two incident-like mute sources keyed by system: `incidents` maps a system
  // to the suppressing incident id; `failing` makes the source throw.
  const incidents = new Map<string, string>();
  const state = { failing: false };
  const incidentSource = {
    id: "suppression",
    noun: "incident",
    linkType: fakeIncidentLink,
    mutedFor: async ({ systemId }: { systemId: string | null }) => {
      if (state.failing) throw new Error("incident database unreachable");
      const id = systemId ? incidents.get(systemId) : undefined;
      return id ? { id, label: `Incident ${id}` } : null;
    },
  };
  const mute = service.muteHandle({
    muteKind: registry.addMuteSource({ source: incidentSource, pluginId: fakeIncidents.pluginId }),
  });

  const store = createProblemStore({ db });
  const outbox = createOutboxStore({ db });
  service.attachRuntime({
    store,
    auth: { resolveReadScope: async () => EMPTY_READ_SCOPE },
    now: () => now.value,
    logger: { warn: () => {}, debug: () => {} },
    userNames: async ({ ids }) => new Map(ids.map((id) => [id, id] as const)),
    scheduleTimer: async () => {},
    scheduleDispatch: async () => {},
  });
  const drain = () =>
    dispatchOutbox({
      db,
      outbox,
      registry,
      now: () => now.value,
      defaultFollowers: async () => [],
      logger: { warn: () => {} },
    });
  const openBad = async () =>
    health.report({
      key: { systemId: "sys-1", environmentId: null },
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: ["http"] },
      observedAt: now.value,
    });
  return { service, store, sent, linkEvents, incidents, state, mute, drain, openBad };
}

describe.skipIf(!isIntegrationEnabled())("problem mutes (Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    db = testDb.db;
    pool = testDb.pool;
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE problems, problem_source_events CASCADE");
  });

  it("links a problem muted at open to the mute's object in the same commit; the link hook sees opened", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    env.incidents.set("sys-1", "inc-1");
    const opened = await env.openBad();
    const links = await pool.query("SELECT link_type_id, object_id, label FROM problem_links");
    expect(links.rows).toEqual([
      { link_type_id: "fakeincident.incident", object_id: "inc-1", label: "Incident inc-1" },
    ]);
    await env.drain();
    expect(env.sent).toEqual([]);
    expect(env.linkEvents).toEqual([{ objectId: "inc-1", eventType: "opened" }]);
    expect(opened.state).toBe("open");
  });

  it("ended() for a mute that still covers the problem changes nothing", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    env.incidents.set("sys-1", "inc-1");
    await env.openBad();
    // e.g. the incident's title changed, or one of its OTHER systems was removed
    await env.mute.ended({ muteId: "inc-1" });
    await env.drain();
    expect(env.sent).toEqual([]);
    const row = await pool.query("SELECT muted_by_id FROM problems");
    expect(row.rows).toEqual([{ muted_by_id: "inc-1" }]);
  });

  it("a mute handing over to another stays silent and links the new mute too", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    env.incidents.set("sys-1", "inc-1");
    await env.openBad();
    env.incidents.set("sys-1", "inc-2"); // inc-1 resolved, inc-2 still suppresses
    now.value = new Date(now.value.getTime() + 5 * MIN);
    await env.mute.ended({ muteId: "inc-1" });
    await env.drain();
    expect(env.sent).toEqual([]);
    const links = await pool.query("SELECT object_id FROM problem_links ORDER BY object_id");
    expect(links.rows.map((r) => r.object_id)).toEqual(["inc-1", "inc-2"]);
    env.incidents.delete("sys-1");
    await env.mute.ended({ muteId: "inc-2" });
    await env.drain();
    expect(env.sent).toEqual(["still-open"]);
  });

  it("the sweep sends the still-open of a mute that ended unreported, once (one drain sends every queued row of a problem, in order)", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    env.incidents.set("sys-1", "inc-1");
    await env.openBad();
    env.incidents.delete("sys-1"); // deleted without anyone calling ended()
    expect(await env.service.reconcileMutes({ limit: 10 })).toBe(1);
    expect(await env.service.reconcileMutes({ limit: 10 })).toBe(0);
    await env.drain();
    expect(env.sent).toEqual(["still-open"]);
  });

  it("a mute source that fails never unmutes (no still-open by mistake)", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    env.incidents.set("sys-1", "inc-1");
    await env.openBad();
    env.incidents.delete("sys-1");
    env.state.failing = true;
    await env.mute.ended({ muteId: "inc-1" });
    await env.service.reconcileMutes({ limit: 10 });
    await env.drain();
    expect(env.sent).toEqual([]);
    env.state.failing = false;
    await env.service.reconcileMutes({ limit: 10 });
    await env.drain();
    expect(env.sent).toEqual(["still-open"]);
  });

  it("a problem opened before the mute is neither muted nor linked by it", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = setup({ now });
    await env.openBad();
    env.incidents.set("sys-1", "inc-1");
    now.value = new Date(now.value.getTime() + MIN);
    await env.openBad();
    await env.drain();
    expect(env.sent).toEqual(["opened"]);
    const links = await pool.query("SELECT object_id FROM problem_links");
    expect(links.rows).toEqual([]);
  });
});
