/**
 * The problem responder against a REAL Postgres: set, clear, `onlyIfUnset`,
 * the timeline entry, the kind read gate (a caller who cannot read the problem
 * gets NOT_FOUND), unknown users, the names in reads, and a deleted user
 * clearing the responder. Gated on CHECKSTACK_IT like the other `*.it.test.ts`.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { AuthUser } from "@checkstack/backend-api";
import { EMPTY_READ_SCOPE } from "@checkstack/common";
import { fixtureHealthKind, fixtureStory } from "@checkstack/problems-common/testing";
import * as schema from "./schema";
import { createProblemsRegistry } from "./registry";
import { createProblemsService } from "./service";
import { createProblemStore, type ProblemsDb } from "./store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const SERVICE: AuthUser = { type: "service", pluginId: "oncall" };
const STRANGER: AuthUser = { type: "user", id: "stranger", accessRules: [] };
const auth = { resolveReadScope: async () => EMPTY_READ_SCOPE };
const users = new Map([
  ["u1", "Ada"],
  ["u2", "Grace"],
]);

let testDb: TestDb<typeof schema>;
let db: ProblemsDb;

function setup() {
  const registry = createProblemsRegistry();
  const service = createProblemsService({ registry });
  registry.addKind({
    kind: fixtureHealthKind,
    pluginId: fixtureHealthKind.ownerPluginId,
    registration: {},
  });
  const health = service.kindHandle(fixtureHealthKind, {});
  service.attachRuntime({
    store: createProblemStore({ db }),
    auth,
    now: () => new Date("2026-06-01T00:00:00Z"),
    logger: { warn: () => {}, debug: () => {} },
    userNames: async ({ ids }) =>
      new Map(ids.map((id) => [id, users.get(id) ?? null] as const)),
    scheduleTimer: async () => {},
    scheduleDispatch: async () => {},
  });
  const open = async () => {
    const result = await health.report({
      key: { systemId: "sys-1", environmentId: null },
      condition: "bad",
      story: fixtureStory(),
      severity: "error",
      title: "Checkout failing",
      evidence: { failingChecks: ["http"] },
      observedAt: new Date("2026-06-01T00:00:00Z"),
    });
    return result.problemId ?? "";
  };
  const set = (args: {
    id: string;
    userId: string | null;
    onlyIfUnset?: boolean;
    user?: AuthUser;
  }) =>
    service.setProblemResponder({
      user: args.user ?? SERVICE,
      auth,
      id: args.id,
      userId: args.userId,
      onlyIfUnset: args.onlyIfUnset ?? false,
    });
  const detail = (id: string) =>
    service.getProblem({ user: SERVICE, auth, id });
  return { service, open, set, detail };
}

describe.skipIf(!isIntegrationEnabled())("problem responder (Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    db = testDb.db;
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.pool.query("TRUNCATE problems, problem_source_events CASCADE");
  });

  it("sets, names, changes and clears the responder with a timeline entry each time", async () => {
    const env = setup();
    const id = await env.open();
    expect(await env.set({ id, userId: "u1" })).toEqual({
      status: "set",
      responderUserId: "u1",
    });
    let detail = await env.detail(id);
    expect([detail.responderUserId, detail.responderName]).toEqual([
      "u1",
      "Ada",
    ]);
    expect(await env.set({ id, userId: "u1" })).toEqual({
      status: "unchanged",
      responderUserId: "u1",
    });
    expect(await env.set({ id, userId: "u2" })).toEqual({
      status: "set",
      responderUserId: "u2",
    });
    expect(await env.set({ id, userId: null })).toEqual({
      status: "cleared",
      responderUserId: null,
    });
    detail = await env.detail(id);
    expect(detail.responderUserId).toBeNull();
    const notes = detail.events
      .filter((e) => e.type === "responder")
      .map((e) => e.note);
    expect(notes).toEqual([
      "Responder: Ada",
      "Responder: Grace",
      "Responder cleared",
    ]);
  });

  it("onlyIfUnset never overwrites a responder", async () => {
    const env = setup();
    const id = await env.open();
    expect(
      (await env.set({ id, userId: "u1", onlyIfUnset: true })).status,
    ).toBe("set");
    expect(await env.set({ id, userId: "u2", onlyIfUnset: true })).toEqual({
      status: "unchanged",
      responderUserId: "u1",
    });
  });

  it("refuses an unknown user and hides a problem the caller cannot read", async () => {
    const env = setup();
    const id = await env.open();
    await expect(env.set({ id, userId: "ghost" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      env.set({ id, userId: "u1", user: STRANGER }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      env.set({ id: "00000000-0000-0000-0000-000000000000", userId: "u1" }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect((await env.detail(id)).responderUserId).toBeNull();
  });

  it("a deleted user is no longer the responder", async () => {
    const env = setup();
    const id = await env.open();
    await env.set({ id, userId: "u1" });
    expect(await env.service.clearResponderOf({ userId: "u1" })).toBe(1);
    expect((await env.detail(id)).responderUserId).toBeNull();
    expect(await env.service.clearResponderOf({ userId: "u1" })).toBe(0);
  });
});
