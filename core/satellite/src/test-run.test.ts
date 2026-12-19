import { describe, expect, mock, test } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import type { ResultMessage, TestRunMessage } from "@checkstack/satellite-common";
import { handleTestRun } from "./test-run";
import type { executeAssignment } from "./execute-assignment";

const runtime = {
  healthCheckRegistry: {} as HealthCheckRegistry,
  collectorRegistry: {} as CollectorRegistry,
  logger: {
    debug: mock(() => {}),
    info: mock(() => {}),
    warn: mock(() => {}),
    error: mock(() => {}),
  } as unknown as Logger,
};

const message: TestRunMessage = {
  type: "test_run",
  correlationId: "c-1",
  assignment: {
    configId: "draft",
    systemId: "",
    strategyId: "http",
    config: {},
    collectors: [
      { id: "entry-1", collectorId: "http.request", config: { secretEnv: { T: "x" } } },
    ],
    intervalSeconds: 60,
  },
  environment: null,
  runSecrets: { "entry-1": { T: "resolved" } },
};

const raw: ResultMessage = {
  type: "result",
  configId: "draft",
  systemId: "",
  status: "healthy",
  latencyMs: 5,
  executedAt: "2026-12-11T00:00:00.000Z",
};

describe("handleTestRun", () => {
  test("runs once and answers with the raw result under the same correlation id", async () => {
    const execute = mock(async () => raw);
    const answer = await handleTestRun({ message, runtime, execute });
    expect(answer).toEqual({ type: "test_result", correlationId: "c-1", result: raw });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  test("hands each collector entry its resolved secretEnv and never fetches config secrets", async () => {
    let seenSecrets: Record<string, string> | undefined;
    let configFetchError: unknown;
    const execute: typeof executeAssignment = async (_a, _e, deps) => {
      seenSecrets = await deps.requestRunSecrets({
        configId: "draft",
        collectorId: "entry-1",
        runId: "r",
      });
      configFetchError = await deps
        .requestConfigSecrets({ configId: "draft", runId: "r" })
        .catch((error: unknown) => error);
      return raw;
    };
    await handleTestRun({ message, runtime, execute });
    expect(seenSecrets).toEqual({ T: "resolved" });
    expect(configFetchError).toBeInstanceOf(Error);
  });

  test("a run that throws answers with an error instead of a result", async () => {
    const answer = await handleTestRun({
      message,
      runtime,
      execute: async () => {
        throw new Error("strategy exploded");
      },
    });
    expect(answer).toEqual({
      type: "test_result",
      correlationId: "c-1",
      error: "strategy exploded",
    });
  });
});
