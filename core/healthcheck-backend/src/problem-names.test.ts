import { describe, expect, it } from "bun:test";
import { defaultProblemStory } from "@checkstack/problems-common";
import { healthCheckProblem } from "@checkstack/healthcheck-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { buildHealthProblemNotification } from "./health-problem-notification";
import { reportHealthCheckProblem } from "./problem-reporter";

const CHECK = "00000000-0000-4000-8000-0000000000c1";
const SYSTEM = "7a1f0c52-0d3e-4b6a-9d6e-2f4f0a9b1c11";
const ENVIRONMENT = "366361b6-e49a-421f-80e0-1c1265752cb7";
const key = { configurationId: CHECK, systemId: SYSTEM, environmentId: ENVIRONMENT };
const NAMES = { checkName: "Checkout HTTP", systemName: "Checkout API", environmentName: "Production" };
const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never;

/** A db whose assignment lookup finds one running assignment. */
function fakeDb() {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () =>
      Promise.resolve([
        {
          intervalSeconds: 60,
          recoverySeconds: null,
          enabled: true,
          paused: false,
          environmentIds: null,
          includeLocal: true,
          satelliteIds: null,
          satelliteEnvironmentIds: null,
        },
      ]),
  };
  return { select: () => chain } as never;
}

function setup() {
  const problems = createInMemoryProblems({ kind: healthCheckProblem, notify: async () => {} });
  let minute = 0;
  const report = (
    names: Partial<typeof NAMES>,
    { healthy = false }: { healthy?: boolean } = {},
  ) =>
    reportHealthCheckProblem({
      db: fakeDb(),
      logger,
      handle: problems.handle,
      key,
      previousCheckStatus: "unhealthy",
      checkStatus: healthy ? "healthy" : "unhealthy",
      runStatus: healthy ? "healthy" : "unhealthy",
      runAt: new Date(Date.UTC(2026, 0, 1, 0, minute++)),
      ...names,
    });
  const only = () => problems.snapshots()[0]!;
  return { problems, report, only };
}

describe("a problem whose names could not be read", () => {
  it("says so in words, never with an id", async () => {
    const { problems, report, only } = setup();
    await report({});
    expect(only().title).toBe("Unknown check failing on Unknown system (Unknown environment)");
    const sent = buildHealthProblemNotification(problems.messages[0]!.context);
    const text = JSON.stringify([sent.title, sent.body, sent.subjects.map((s) => s.name)]);
    expect(text).toContain("Unknown");
    for (const id of [CHECK, SYSTEM, ENVIRONMENT]) expect(text).not.toContain(id);
  });

  it("gets its names on the next run that knows them, in the opening evidence too", async () => {
    const { report, only } = setup();
    await report({ checkName: NAMES.checkName, systemName: NAMES.systemName });
    await report(NAMES);
    expect(only().title).toBe("Checkout HTTP failing on Checkout API (Production)");
    expect(only().evidenceAtOpen.environmentName).toBe("Production");
  });

  it("keeps the last known name when a later run cannot read it", async () => {
    const { report, only } = setup();
    await report(NAMES);
    await report({ checkName: NAMES.checkName });
    expect(only().title).toBe("Checkout HTTP failing on Checkout API (Production)");
    expect(only().evidenceLatest.environmentName).toBe("Production");
  });

  it("repairs a stored id on a report that only clears", async () => {
    const { report, only } = setup();
    // What a release candidate stored: the id in the place of the name.
    await report(NAMES);
    const stored = setup();
    await stored.problems.handle.report({
      key,
      condition: "bad",
      severity: "critical",
      title: `Checkout HTTP failing on Checkout API (${ENVIRONMENT})`,
      evidence: { ...only().evidenceAtOpen, environmentName: ENVIRONMENT },
      story: defaultProblemStory({ title: "Checkout failing", summary: null }),
      observedAt: new Date(Date.UTC(2026, 0, 1)),
    });
    await stored.report(NAMES, { healthy: true });
    expect(stored.only().title).toBe("Checkout HTTP failing on Checkout API (Production)");
    expect(stored.only().evidenceAtOpen.environmentName).toBe("Production");
  });
});
