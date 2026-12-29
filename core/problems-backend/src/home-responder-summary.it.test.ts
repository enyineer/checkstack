/**
 * The Home "who is handling it" line for a system with SEVERAL open problems,
 * from the real problems table (the provider problems contributes to triage).
 *
 * Several people may each handle a different problem of one system. Home names
 * the person handling the MOST SEVERE problem and counts the others ("Ada +1
 * other"). The unit tests pin the pure summary; only a real Postgres proves the
 * SQL (`responderRowsBySystem`: open problems with a responder, per system) and
 * the shape handed to triage (`userId`, `name`, `others`) is what Home renders.
 *
 * Gated on CHECKSTACK_IT (shared compose Postgres), like the other
 * `*.it.test.ts` files.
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
const NOW = new Date("2026-06-01T12:00:00Z");
const auth = { resolveReadScope: async () => EMPTY_READ_SCOPE };
const people = new Map([
  ["ada", "Ada"],
  ["grace", "Grace"],
  ["linus", "Linus"],
]);
let testDb: TestDb<typeof schema>;
let db: ProblemsDb;

function setup() {
  const problemsRegistry = createProblemsRegistry();
  const problems = createProblemsService({ registry: problemsRegistry });
  problemsRegistry.addKind({
    kind: fixtureHealthKind,
    pluginId: fixtureHealthKind.ownerPluginId,
    registration: {},
  });
  const health = problems.kindHandle(fixtureHealthKind, {});
  problems.attachRuntime({
    store: createProblemStore({ db }),
    announceRemoved: async () => {},
    auth,
    now: () => NOW,
    logger: { warn: () => {}, debug: () => {} },
    userNames: async ({ ids }) =>
      new Map(ids.map((id) => [id, people.get(id) ?? null] as const)),
    scheduleTimer: async () => {},
    scheduleDispatch: async () => {},
  });

  /** Open one problem (one environment of a system) and name its responder. */
  const open = async ({
    systemId,
    environmentId,
    severity,
    responder,
  }: {
    systemId: string;
    environmentId: string;
    severity: "warning" | "error" | "critical";
    responder?: string;
  }) => {
    const result = await health.report({
      key: { systemId, environmentId },
      condition: "bad",
      story: fixtureStory(),
      severity,
      title: `${systemId}/${environmentId} failing`,
      evidence: { failingChecks: ["http"] },
      observedAt: NOW,
    });
    const id = result.problemId ?? "";
    if (responder) {
      await problems.setProblemResponder({
        user: SERVICE,
        auth,
        id,
        userId: responder,
        onlyIfUnset: false,
      });
    }
    return id;
  };

  // The responder provider problems contributes to triage's Home is exactly
  // `respondersOfSystems`; triage merges and renders it (pinned by triage's own
  // service tests, which cannot reach this package's table).
  const home = async () => {
    const found = await problems.respondersOfSystems({
      systemIds: ["sys-1", "sys-2", "sys-3"],
    });
    return new Map(
      ["sys-1", "sys-2", "sys-3"].map(
        (id) => [id, found.get(id) ?? null] as const,
      ),
    );
  };
  return { problems, open, home };
}

describe.skipIf(!isIntegrationEnabled())(
  "Home responder summary over several problems (Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      db = testDb.db;
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      await testDb.pool.query(
        "TRUNCATE problems, problem_source_events CASCADE",
      );
    });

    it("names the responder of the most severe problem and counts the other people", async () => {
      const { open, home } = setup();
      // sys-1: three open problems, three different people. The critical one wins.
      await open({
        systemId: "sys-1",
        environmentId: "dev",
        severity: "warning",
        responder: "grace",
      });
      await open({
        systemId: "sys-1",
        environmentId: "prod",
        severity: "critical",
        responder: "ada",
      });
      await open({
        systemId: "sys-1",
        environmentId: "stage",
        severity: "error",
        responder: "linus",
      });
      // sys-2: two problems, ONE person on both: nobody else.
      await open({
        systemId: "sys-2",
        environmentId: "prod",
        severity: "error",
        responder: "grace",
      });
      await open({
        systemId: "sys-2",
        environmentId: "dev",
        severity: "warning",
        responder: "grace",
      });
      // sys-3: a problem nobody handles: no responder at all.
      await open({
        systemId: "sys-3",
        environmentId: "prod",
        severity: "error",
      });

      const responders = await home();
      expect(responders.get("sys-1")).toEqual({
        userId: "ada",
        name: "Ada",
        others: 2,
      });
      expect(responders.get("sys-2")).toEqual({
        userId: "grace",
        name: "Grace",
        others: 0,
      });
      expect(responders.get("sys-3")).toBeNull();
    });

    it("a problem that closes or loses its responder stops counting", async () => {
      const { open, home, problems } = setup();
      const critical = await open({
        systemId: "sys-1",
        environmentId: "prod",
        severity: "critical",
        responder: "ada",
      });
      await open({
        systemId: "sys-1",
        environmentId: "dev",
        severity: "warning",
        responder: "grace",
      });
      expect((await home()).get("sys-1")).toEqual({
        userId: "ada",
        name: "Ada",
        others: 1,
      });

      // Ada steps away from the critical one: the next most severe responder leads.
      await problems.setProblemResponder({
        user: SERVICE,
        auth,
        id: critical,
        userId: null,
        onlyIfUnset: false,
      });
      expect((await home()).get("sys-1")).toEqual({
        userId: "grace",
        name: "Grace",
        others: 0,
      });
    });

    it("a deleted user is no longer named", async () => {
      const { open, home, problems } = setup();
      await open({
        systemId: "sys-1",
        environmentId: "prod",
        severity: "error",
        responder: "ada",
      });
      await open({
        systemId: "sys-1",
        environmentId: "dev",
        severity: "warning",
        responder: "grace",
      });
      expect(await problems.clearResponderOf({ userId: "ada" })).toBe(1);
      expect((await home()).get("sys-1")).toEqual({
        userId: "grace",
        name: "Grace",
        others: 0,
      });
    });
  },
);
