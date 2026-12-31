import { describe, expect, it, mock } from "bun:test";
import type { ProblemMessage } from "@checkstack/problems-common";
import {
  healthProblemCollapseKey,
  healthStatusAlertType,
  type HealthCheckProblemEvidence,
  type HealthCheckProblemKey,
} from "@checkstack/healthcheck-common";
import {
  buildHealthProblemNotification,
  dispatchHealthProblemMessage,
  type HealthProblemNotifyContext,
} from "./health-problem-notification";

const evidence = ({
  environmentName = "prod",
  status = "unhealthy",
}: {
  environmentName?: string | null;
  status?: HealthCheckProblemEvidence["status"];
} = {}): HealthCheckProblemEvidence => ({
  checkName: "API",
  systemName: "Payments",
  environmentName,
  status,
  runStatus: status,
  runAt: "2026-01-01T00:00:00.000Z",
  latencyMs: 120,
  sourceLabel: "Local",
  failure: "Assertion failed: statusCode equals 200",
  collectors: [],
});

function context({
  message = "opened",
  key = { configurationId: "c1", systemId: "s1", environmentId: "env-prod" },
  latest = evidence(),
  severity = "critical",
  flapSummary = null,
}: {
  message?: ProblemMessage;
  key?: HealthCheckProblemKey;
  latest?: HealthCheckProblemEvidence;
  severity?: HealthProblemNotifyContext["problem"]["severity"];
  flapSummary?: string | null;
} = {}): HealthProblemNotifyContext {
  return {
    message,
    idempotencyKey: "problem:p1:3",
    flapSummary,
    defaultFollowerUserIds: [],
    problem: {
      id: "p1",
      kindId: "healthcheck.check-failing",
      key,
      story: { headline: { key: "problems.story.default-headline", default: "API failing" }, findings: [], links: [] },
      title: "API failing on Payments (prod)",
      summary: null,
      severity,
      state: "open",
      systemId: key.systemId,
      environmentId: key.environmentId,
      openedAt: new Date(0),
      closedAt: null,
      flapCount: 0,
      flapStartedAt: null,
      occurrence: 1,
      evidenceAtOpen: latest,
      evidenceLatest: latest,
      evidenceAtClose: null,
      href: "/problems/p1",
    },
  };
}

describe("buildHealthProblemNotification", () => {
  it("keeps the health alert type and check/system follow targets, so stored follows still match", () => {
    const input = buildHealthProblemNotification(context());
    expect(input.alertTypeId).toBe(healthStatusAlertType.id);
    expect(JSON.stringify(input.about)).toContain("c1");
    expect(JSON.stringify(input.about)).toContain("s1");
  });

  it("links to the problem permalink and threads every message of one problem", () => {
    const opened = buildHealthProblemNotification(context());
    const recovered = buildHealthProblemNotification(context({ message: "recovered" }));
    expect(opened.action).toEqual({ label: "View problem", url: "/problems/p1" });
    expect(opened.collapseKey).toBe(healthProblemCollapseKey("p1"));
    expect(opened.references).toEqual([{ kind: "problems.problem", id: "p1" }]);
    expect(recovered.collapseKey).toBe(opened.collapseKey);
    expect(opened.thread).toEqual({ event: "start" });
    expect(recovered.thread).toEqual({ event: "resolve" });
    expect(buildHealthProblemNotification(context({ message: "flapping" })).thread).toEqual({
      event: "update",
    });
  });

  it("passes the outbox idempotency key through", () => {
    expect(buildHealthProblemNotification(context()).idempotencyKey).toBe("problem:p1:3");
  });

  it("carries the environment only for an environment slice", () => {
    expect(buildHealthProblemNotification(context()).originEnvironmentId).toBe("env-prod");
    const envless = buildHealthProblemNotification(
      context({
        key: { configurationId: "c1", systemId: "s1", environmentId: null },
        latest: evidence({ environmentName: null }),
      }),
    );
    expect(envless.originEnvironmentId).toBeUndefined();
    expect(envless.title).toBe("API is down on Payments");
  });

  it("words each message and maps importance from severity", () => {
    const opened = buildHealthProblemNotification(context());
    expect(opened.title).toBe("API is down on Payments (prod)");
    expect(opened.importance).toBe("critical");
    expect(opened.body).toContain("statusCode equals 200");

    const flapping = buildHealthProblemNotification(
      context({ message: "flapping", flapSummary: "came back 3 times in 1 h" }),
    );
    expect(flapping.title).toContain("keeps failing");
    expect(flapping.body).toContain("came back 3 times in 1 h");

    const recovered = buildHealthProblemNotification(
      context({ message: "recovered", latest: evidence({ status: "healthy" }) }),
    );
    expect(recovered.title).toBe("API recovered on Payments (prod)");
    expect(recovered.importance).toBe("info");

    const degraded = buildHealthProblemNotification(
      context({ message: "deescalated", severity: "warning", latest: evidence({ status: "degraded" }) }),
    );
    expect(degraded.importance).toBe("warning");
  });
});

describe("a problem closed because nothing checks it anymore", () => {
  it("does not claim a recovery, and still resolves the thread", () => {
    const input = buildHealthProblemNotification(context({ message: "recovered" }));
    expect(input.title).toBe("API is no longer checked on Payments (prod)");
    expect(input.body).not.toContain("recovered");
    expect(input.thread).toEqual({ event: "resolve" });
    // Nothing is wrong anymore that the platform watches: it counts as over.
    expect(input.stage).toBe("over");
  });
});

describe("the stage of a health problem message", () => {
  it("is over only for the recovered message, never for flapping", () => {
    const stageOf = (message: Parameters<typeof context>[0]) =>
      buildHealthProblemNotification(context(message)).stage;
    expect(stageOf({ message: "opened" })).toBe("opened");
    expect(stageOf({ message: "escalated" })).toBe("update");
    expect(stageOf({ message: "flapping" })).toBe("update");
    expect(stageOf({ message: "still-open" })).toBe("update");
    expect(stageOf({ message: "recovered" })).toBe("over");
  });
});

describe("dispatchHealthProblemMessage", () => {
  it("skips a de-escalation when the assignment suppresses de-escalations", async () => {
    const notifyFollowers = mock(async () => ({ notifiedCount: 1 }));
    const result = await dispatchHealthProblemMessage({
      context: context({ message: "deescalated", severity: "warning" }),
      notifyFollowers,
      getPolicy: async () => ({ suppressDeEscalations: true }),
    });
    expect(result).toBe("suppressed");
    expect(notifyFollowers).not.toHaveBeenCalled();
  });

  it("sends a de-escalation when the policy lookup fails", async () => {
    const notifyFollowers = mock(async () => ({ notifiedCount: 1 }));
    const result = await dispatchHealthProblemMessage({
      context: context({ message: "deescalated", severity: "warning" }),
      notifyFollowers,
      getPolicy: async () => {
        throw new Error("db down");
      },
    });
    expect(result).toBe("sent");
    expect(notifyFollowers).toHaveBeenCalledTimes(1);
  });

  it("never consults the policy for other messages, and lets delivery errors reach the outbox", async () => {
    const getPolicy = mock(async () => ({ suppressDeEscalations: true }));
    await dispatchHealthProblemMessage({
      context: context({ message: "escalated" }),
      notifyFollowers: async () => ({ notifiedCount: 1 }),
      getPolicy,
    });
    expect(getPolicy).not.toHaveBeenCalled();
    await expect(
      dispatchHealthProblemMessage({
        context: context(),
        notifyFollowers: async () => {
          throw new Error("notification backend down");
        },
        getPolicy,
      }),
    ).rejects.toThrow("notification backend down");
  });
});
