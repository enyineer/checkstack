import type { Logger } from "@checkstack/backend-api";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import { extractErrorMessage } from "@checkstack/common";
import type {
  ResultMessage,
  TestResultMessage,
  TestRunMessage,
} from "@checkstack/satellite-common";
import { executeAssignment } from "./execute-assignment";

type Execute = typeof executeAssignment;

/**
 * Answer a `test_run` ("Test now" on a satellite location): run the assignment
 * ONCE through the same `executeAssignment` path as a scheduled run and return
 * the RAW result as a `test_result`. Nothing is scheduled, buffered or reported
 * as a run.
 *
 * The core resolves every secret before it sends the test, so the run needs no
 * JIT round-trip: `secretEnv` values come from the message's `runSecrets`, and
 * a config that still carries an unresolved marker is refused (the shared
 * fail-closed check inside `executeAssignment`).
 */
export async function handleTestRun({
  message,
  runtime,
  execute = executeAssignment,
}: {
  message: TestRunMessage;
  runtime: {
    healthCheckRegistry: HealthCheckRegistry;
    collectorRegistry: CollectorRegistry;
    logger: Logger;
  };
  execute?: Execute;
}): Promise<TestResultMessage> {
  const { correlationId, assignment, environment, runSecrets } = message;
  try {
    const result: ResultMessage = await execute(
      assignment,
      environment,
      {
        // `collectorId` here is the collector ENTRY id (see executeAssignment).
        requestRunSecrets: async ({ collectorId: entryId }) =>
          runSecrets?.[entryId] ?? {},
        requestConfigSecrets: () =>
          Promise.reject(
            new Error(
              "A test run carries its config secrets already resolved; none may be fetched.",
            ),
          ),
      },
      runtime,
    );
    return { type: "test_result", correlationId, result };
  } catch (error) {
    return {
      type: "test_result",
      correlationId,
      error: extractErrorMessage(error),
    };
  }
}
