import type { ExampleScopeResult } from "@checkstack/automation-common";

const SENSITIVE_KEY =
  /secret|token|password|passwd|api[-_]?key|authorization|credential|private[-_]?key|cookie/i;

/**
 * Replace the value of every sensitive-looking key with `[redacted]`, at any
 * depth. Stored run data already has resolved secret values masked; this is
 * the second line so example values shown in the editor can never reveal a
 * credential that slipped into a payload under an obvious key.
 */
export function redactSensitive<T>({ value }: { value: T }): T {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive({ value: item })) as T;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key)
        ? "[redacted]"
        : redactSensitive({ value: child });
    }
    return out as T;
  }
  return value;
}

/** Build the example scope from a real run's data (redacted). */
export function exampleScopeFromRun({
  event,
  payload,
  artifacts,
  runAt,
}: {
  event: string;
  payload: Record<string, unknown>;
  artifacts: Record<string, unknown>;
  runAt: Date;
}): ExampleScopeResult {
  return {
    source: "last-run",
    runAt,
    trigger: { event, payload: redactSensitive({ value: payload }) },
    artifacts: redactSensitive({ value: artifacts }),
  };
}

/** Build the example scope from a schema example (nothing real to show). */
export function exampleScopeFromSample({
  event,
  payload,
}: {
  event: string;
  payload: Record<string, unknown>;
}): ExampleScopeResult {
  return { source: "sample", trigger: { event, payload }, artifacts: {} };
}
