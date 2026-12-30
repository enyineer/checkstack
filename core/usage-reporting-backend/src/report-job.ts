import type { ReportLevel } from "@checkstack/usage-reporting-common";
import { utcDay } from "./recorder";
import type { UsageReportingService } from "./service";
import type { UsageStore } from "./store";

/** Counters older than this are dropped even when reporting is off. */
export const RETENTION_DAYS = 7;
export const SEND_TIMEOUT_MS = 5000;

export type RunResult =
  | { outcome: "skipped"; reason: "off" | "secondary-instance" }
  | { outcome: "sent"; status: "ok" }
  | { outcome: "failed"; status: string };

export type SendFetch = (
  input: string,
  init: RequestInit,
) => Promise<Pick<Response, "ok" | "status">>;

const daysBefore = ({ date, days }: { date: Date; days: number }): Date =>
  new Date(date.getTime() - days * 24 * 60 * 60 * 1000);

/**
 * One run of the daily job: prune old counters, then (if opted in) build the
 * report for the previous UTC day, POST it, record the outcome and delete the
 * counters it covered. Everything external is injected so the send/skip
 * behavior is testable without a network.
 *
 * Failure is recorded in `lastReportStatus` and returned, never thrown here:
 * the caller decides whether the queue should retry.
 */
export async function runDailyReport({
  store,
  service,
  fetch: send,
  endpoint,
  isSecondaryInstance,
  now = () => new Date(),
  log,
}: {
  store: UsageStore;
  service: UsageReportingService;
  fetch: SendFetch;
  endpoint: string;
  /** A PR-preview style instance never reports. */
  isSecondaryInstance: boolean;
  now?: () => Date;
  log?: (message: string) => void;
}): Promise<RunResult> {
  const at = now();
  // Prune even when off, so stale rows never linger.
  await store.pruneBefore({ day: utcDay({ date: daysBefore({ date: at, days: RETENTION_DAYS }) }) });

  if (isSecondaryInstance) return { outcome: "skipped", reason: "secondary-instance" };
  const { level } = await service.getEffective();
  if (level === "off") return { outcome: "skipped", reason: "off" };

  const day = utcDay({ date: daysBefore({ date: at, days: 1 }) });
  const report = await service.buildReportForDay({ day, level: level as ReportLevel });

  let status: string;
  try {
    const response = await send(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(report),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    status = response.ok ? "ok" : `http-${response.status}`;
  } catch (error) {
    const name =
      typeof error === "object" && error !== null && "name" in error
        ? String(error.name)
        : "";
    status = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network-error";
    log?.(`Usage report not sent (${status})`);
  }

  await store.saveLastReport({ at, payload: report, status });
  if (status === "ok") {
    await store.deleteUpTo({ day });
    return { outcome: "sent", status: "ok" };
  }
  return { outcome: "failed", status };
}
