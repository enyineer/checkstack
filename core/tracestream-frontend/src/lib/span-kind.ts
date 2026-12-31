import type {
  TelemetrySpanKind,
  TelemetrySpanStatusCode,
} from "@checkstack/telemetry-common";

const KIND_LABELS: Record<TelemetrySpanKind, string> = {
  internal: "Internal",
  server: "Server",
  client: "Client",
  producer: "Producer",
  consumer: "Consumer",
};

/** The kind of a step, as shown on screen. */
export function spanKindLabel(kind: TelemetrySpanKind): string {
  return KIND_LABELS[kind];
}

const STATUS_LABELS: Record<TelemetrySpanStatusCode, string> = {
  // OpenTelemetry's "unset": the step ended and nobody reported an error.
  unset: "No error",
  ok: "OK",
  error: "Error",
};

/** The result of a step, as shown on screen. */
export function spanStatusLabel(status: TelemetrySpanStatusCode): string {
  return STATUS_LABELS[status];
}
