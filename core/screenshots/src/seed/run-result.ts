import type { AssertionOutcome } from "@checkstack/healthcheck-common";

/** One demo run: its status and how long it took. */
export interface Sample {
  status: "healthy" | "degraded" | "unhealthy";
  latencyMs: number;
}

/** What a demo check asks for, as far as its runs repeat it. */
export interface RunShape {
  strategyId: string;
  /** Strategy config; its host and port are where a failed run could not connect. */
  config: Record<string, unknown>;
  /** The HTTP request the check grades; absent for a check without check items. */
  request?: { entryId: string; collectorId: string; latencyLimitMs: number };
}

/** Rules of a demo HTTP request: the wrong status fails it, slowness degrades it. */
export function demoRequestRules({ status, latencyLimitMs }: { status: number; latencyLimitMs: number }) {
  return [
    { field: "statusCode", operator: "equals", value: status },
    { field: "responseTimeMs", operator: "lessThan", value: latencyLimitMs, severity: "degraded" },
  ] as const;
}

function outcome({
  field,
  operator,
  value,
  actual,
  passed,
}: {
  field: string;
  operator: string;
  value: number;
  actual: number;
  passed: boolean;
}): AssertionOutcome {
  return {
    key: `${field}|${operator}|${value}`,
    ruleId: field,
    field,
    operator,
    value: String(value),
    valueType: "number",
    passed,
    state: passed ? "pass" : "fail",
    actual: String(actual),
  };
}

function targetOf(config: Record<string, unknown>): string | undefined {
  const host = config.host ?? config.hostname;
  if (typeof host !== "string") return undefined;
  return typeof config.port === "number" ? `${host}:${config.port}` : host;
}

/**
 * The outcome a check can really have: without rules nothing grades a run as
 * degraded, a probe either completes or it does not.
 */
export function possibleStatus({
  status,
  shape,
}: {
  status: Sample["status"];
  shape: Pick<RunShape, "request">;
}): Sample["status"] {
  return status === "degraded" && !shape.request ? "unhealthy" : status;
}

/**
 * A run's stored `result`, shaped like the real write path: timings for the
 * waterfall, and for a run that did not pass the reason it failed (a rule with
 * the received value, or the connection that failed), so every demo failure
 * explains itself on the run lists.
 */
export function buildRunResult({
  shape,
  sample,
}: {
  shape: RunShape;
  sample: Sample;
}): Record<string, unknown> {
  const { request } = shape;
  if (!request && sample.status !== "healthy") {
    const target = targetOf(shape.config);
    return {
      status: sample.status,
      latencyMs: sample.latencyMs,
      message: "Connection timeout",
      metadata: {
        connected: false,
        transport: {
          stage: "connect",
          timedOut: true,
          message: "Connection timeout",
          ...(target ? { target } : {}),
        },
      },
    };
  }

  // Transport phases in RunTimingsSchema's keys (dns, connect, tls, wait, transfer).
  const isTls = shape.strategyId === "healthcheck-tls.tls" || request !== undefined;
  const dnsMs = Math.round(sample.latencyMs * 0.1);
  const connectMs = Math.round(sample.latencyMs * 0.2);
  const tlsMs = isTls ? Math.round(sample.latencyMs * 0.15) : undefined;
  const transferMs = Math.round(sample.latencyMs * 0.15);
  const waitMs = Math.max(0, sample.latencyMs - dnsMs - connectMs - (tlsMs ?? 0) - transferMs);
  const timings = { dnsMs, connectMs, ...(tlsMs === undefined ? {} : { tlsMs }), waitMs, transferMs };
  const metadata: Record<string, unknown> = { connected: true, timings };

  if (request) {
    const failed = sample.status === "unhealthy";
    // The received values follow the status, so the rules below agree with it.
    const responseTimeMs =
      sample.status === "degraded"
        ? Math.max(sample.latencyMs, request.latencyLimitMs + 40)
        : Math.min(sample.latencyMs, request.latencyLimitMs - 1);
    const statusCode = failed ? 503 : 200;
    const assertions = [
      outcome({ field: "statusCode", operator: "equals", value: 200, actual: statusCode, passed: !failed }),
      outcome({
        field: "responseTimeMs",
        operator: "lessThan",
        value: request.latencyLimitMs,
        actual: responseTimeMs,
        passed: sample.status !== "degraded",
      }),
    ];
    metadata.collectors = {
      [request.entryId]: {
        _collectorId: request.collectorId,
        statusCode,
        statusText: failed ? "Service Unavailable" : "OK",
        responseTimeMs,
        success: !failed,
        _assertions: assertions,
        _verdict: {
          verdict: sample.status,
          decidedBy: assertions.filter((entry) => !entry.passed).map((entry) => entry.ruleId),
          groups: [],
        },
      },
    };
  }
  return { status: sample.status, latencyMs: sample.latencyMs, metadata };
}
