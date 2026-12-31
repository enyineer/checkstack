import { describe, expect, mock, test } from "bun:test";
import type { SystemAccessResolver } from "@checkstack/triage-backend-api";
import { createTriageChangeNotifier } from "@checkstack/triage-backend-api";
import {
  createAutomationTaskSource,
  createAutomationTriageSource,
  deriveAutomationFailedTasks,
  deriveAutomationTriageDrafts,
  type AutomationRunRow,
} from "./triage-source";

const NOW = new Date("2026-06-01T12:00:00.000Z");
const at = (minutesAgo: number) =>
  new Date(NOW.getTime() - minutesAgo * 60_000);

const run = (overrides: Partial<AutomationRunRow>): AutomationRunRow => ({
  id: "r1",
  automationId: "a1",
  automationName: "Open incident",
  systemIds: ["s1"],
  status: "failed",
  errorMessage: "boom",
  startedAt: at(10),
  ...overrides,
});

describe("deriveAutomationTriageDrafts", () => {
  test("folds failed runs per automation and system, gated on the automation", () => {
    const drafts = deriveAutomationTriageDrafts({
      failedRuns: [
        run({ id: "r1", startedAt: at(30) }),
        run({ id: "r2", startedAt: at(5), errorMessage: "latest" }),
        run({ id: "r3", systemIds: [] }),
      ],
      successfulRuns: [],
    });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      systemId: "s1",
      dedupeKey: "a1",
      gateResourceId: "a1",
      kind: "automation.automation",
      severity: "warn",
      foldedCount: 2,
      foldedUnit: "runs",
      detail: "latest",
      since: at(30).toISOString(),
      href: "/automations/a1/runs/r2",
    });
  });

  test("a run about several systems is an issue on each of them", () => {
    const drafts = deriveAutomationTriageDrafts({
      failedRuns: [run({ systemIds: ["s1", "s2"], startedAt: at(20) })],
      successfulRuns: [run({ id: "ok", status: "success", systemIds: ["s2"], startedAt: at(2) })],
    });
    expect(drafts.map((draft) => draft.systemId)).toEqual(["s1"]);
  });

  test("a later successful run for the same system clears the issue", () => {
    expect(
      deriveAutomationTriageDrafts({
        failedRuns: [run({ startedAt: at(20) })],
        successfulRuns: [run({ id: "ok", status: "success", startedAt: at(2) })],
      }),
    ).toEqual([]);
    // ...but not a success on another system.
    expect(
      deriveAutomationTriageDrafts({
        failedRuns: [run({ startedAt: at(20) })],
        successfulRuns: [
          run({ id: "ok", status: "success", systemIds: ["s2"], startedAt: at(2) }),
        ],
      }),
    ).toHaveLength(1);
  });

  test("the source skips the success query when nothing failed", async () => {
    const listSuccessfulRunsSince = mock(async () => []);
    const source = createAutomationTriageSource({
      reader: { listFailedRunsSince: async () => [], listSuccessfulRunsSince },
      now: () => NOW,
    });
    expect(await source.readAll()).toEqual([]);
    expect(listSuccessfulRunsSince).not.toHaveBeenCalled();
    expect(source.resourceType).toBe("automation.automation");
  });

  test("subscribes triage to the run notifier so a finished run refreshes Home", () => {
    const notifier = createTriageChangeNotifier();
    const source = createAutomationTriageSource({
      reader: { listFailedRunsSince: async () => [], listSuccessfulRunsSince: async () => [] },
      notifier,
      now: () => NOW,
    });
    const seen: unknown[] = [];
    source.subscribe?.((args) => seen.push(args));
    notifier.notify({ systemIds: ["sys-1"] });
    expect(seen).toEqual([{ systemIds: ["sys-1"] }]);
  });

  test("without a notifier the source has no change subscription", () => {
    const source = createAutomationTriageSource({
      reader: { listFailedRunsSince: async () => [], listSuccessfulRunsSince: async () => [] },
    });
    expect(source.subscribe).toBeUndefined();
  });
});

describe("deriveAutomationFailedTasks", () => {
  test("one task per automation, newest first, scoped by system", () => {
    const tasks = deriveAutomationFailedTasks({
      failedRuns: [
        run({ id: "r1", automationId: "a1", startedAt: at(100) }),
        run({ id: "r2", automationId: "a1", startedAt: at(50) }),
        run({ id: "r3", automationId: "a2", startedAt: at(10), systemIds: [] }),
        run({ id: "r4", automationId: "a3", systemIds: ["elsewhere"] }),
      ],
      systemIds: ["s1"],
    });
    expect(tasks.map((t) => [t.localId, t.kind])).toEqual([
      ["a2", "automation.failed"],
      ["a1", "automation.failed"],
    ]);
    expect(tasks[1].detail).toBe("2 failed runs in 24 h: boom");
  });
});

describe("createAutomationTaskSource (handler-enforced authz)", () => {
  const reader = {
    listFailedRunsSince: async () => [
      run({ automationId: "a1" }),
      run({ automationId: "a2", id: "r2" }),
    ],
    listSuccessfulRunsSince: async () => [],
  };
  // Only user "u" holds a team MANAGE grant, on a2.
  const resolver: SystemAccessResolver = {
    accessibleSystemIds: mock(
      async ({
        userId,
        systemIds,
        action,
        hasGlobalAccess,
      }: {
        userId: string;
        systemIds: string[];
        action: "read" | "operate" | "manage";
        hasGlobalAccess: boolean;
      }) =>
        hasGlobalAccess
          ? systemIds
          : userId === "u" && action === "manage"
          ? systemIds.filter((id) => id === "a2")
          : [],
    ),
  };
  const source = createAutomationTaskSource({
    reader,
    resolver,
    now: () => NOW,
  });

  test("a global automation manager sees every failing automation", async () => {
    const result = await source.readForPrincipal({
      principal: {
        type: "user",
        id: "g",
        accessRules: ["automation.automation.manage"],
      },
      systemIds: null,
    });
    expect(result.tasks.map((t) => t.localId).toSorted()).toEqual([
      "a1",
      "a2",
    ]);
  });

  test("a team manager sees only automations their team manages", async () => {
    const result = await source.readForPrincipal({
      principal: { type: "user", id: "u", accessRules: [] },
      systemIds: null,
    });
    expect(result.tasks.map((t) => t.localId)).toEqual(["a2"]);
  });

  test("a reader without a manage grant sees nothing", async () => {
    const result = await source.readForPrincipal({
      principal: {
        type: "user",
        id: "r",
        accessRules: ["automation.automation.read"],
      },
      systemIds: null,
    });
    expect(result).toEqual({ accessible: false, tasks: [] });
  });
});
