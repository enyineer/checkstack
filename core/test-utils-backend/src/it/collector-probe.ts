import type { CollectorResult } from "@checkstack/backend-api";
import {
  evaluateAssertionSet,
  extractErrorMessage,
  normalizeAssertionSet,
} from "@checkstack/common";

/**
 * Test-only helper for the real-protocol (`*.it.test.ts`) suites. It drives a
 * strategy + collector pair the way the queue executor does: `createClient`,
 * validate the collector config, `execute`, then evaluate assertions.
 *
 * Outcome semantics mirror the executor:
 * - a throw from `createClient` / `execute`, or a non-empty `error` on the
 *   collector result, is a TRANSPORT failure (`transportFailure` set, verdict
 *   `unhealthy`, assertions NOT evaluated);
 * - otherwise the verdict comes from the assertions against `result`, or is
 *   `healthy` when there are none.
 */
export interface ProbeOutcome<TResult> {
  /** Message of a transport failure (thrown error or collector `error`). */
  transportFailure?: string;
  result?: TResult;
  verdict: "healthy" | "degraded" | "unhealthy";
  /** Assertion summary, when an assertion decided the verdict. */
  summary?: string;
}

export async function runProbe<TClient, TCollectorConfig, TResult extends Record<string, unknown>>({
  strategy,
  strategyConfig,
  collector,
  collectorConfig,
  rules,
}: {
  strategy: {
    createClient(config: unknown): Promise<{ client: TClient; close(): void }>;
  };
  strategyConfig: unknown;
  collector: {
    config: { validate(data: unknown): TCollectorConfig };
    execute(args: {
      config: TCollectorConfig;
      client: TClient;
      pluginId: string;
    }): Promise<CollectorResult<TResult>>;
  };
  collectorConfig: unknown;
  /** Assertion rules (the same shape the editor stores). */
  rules?: unknown;
}): Promise<ProbeOutcome<TResult>> {
  let connected: { client: TClient; close(): void } | undefined;
  try {
    connected = await strategy.createClient(strategyConfig);
    const collected = await collector.execute({
      config: collector.config.validate(collectorConfig),
      client: connected.client,
      pluginId: "it-probe",
    });
    if (collected.error) {
      return {
        transportFailure: collected.error,
        result: collected.result,
        verdict: "unhealthy",
      };
    }
    if (rules === undefined) {
      return { result: collected.result, verdict: "healthy" };
    }
    const evaluation = evaluateAssertionSet({
      set: normalizeAssertionSet(rules),
      result: { ...collected.result },
    });
    return {
      result: collected.result,
      verdict: evaluation.verdict,
      summary: evaluation.summary,
    };
  } catch (error) {
    return {
      transportFailure: extractErrorMessage(error),
      verdict: "unhealthy",
    };
  } finally {
    connected?.close();
  }
}
