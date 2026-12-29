import type { z } from "zod";
import {
  usageReportSchemas,
  type AnyUsageReport,
} from "@checkstack/usage-reporting-common/report";

/**
 * A report as stored and aggregated, whatever schema version produced it. Every
 * version keeps the fields the aggregation reads; only `schemaVersion` varies.
 */
export type VersionedReport = Omit<AnyUsageReport, "schemaVersion"> & {
  schemaVersion: number;
};

/** The schema to validate each declared `schemaVersion` with. */
export type ReportSchemas = Readonly<Record<number, z.ZodType<VersionedReport>>>;

/** Request bodies above this are rejected without being parsed. */
export const MAX_BODY_BYTES = 256 * 1024;
/** Reports covering a period older than this are stale (retention is 90 days). */
const MAX_PERIOD_AGE_MS = 90 * 24 * 60 * 60 * 1000;
/** Tolerated clock skew for a period that starts in the future. */
const MAX_PERIOD_FUTURE_MS = 2 * 24 * 60 * 60 * 1000;
const MAX_ISSUES_REPORTED = 10;

export type ParseResult =
  | { ok: true; report: VersionedReport; periodStart: string }
  | { ok: false; error: string };

const acceptedVersions = ({ schemas }: { schemas: ReportSchemas }): string =>
  Object.keys(schemas)
    .toSorted((a, b) => Number(a) - Number(b))
    .join(", ");

/**
 * Validate a raw report object with the schema of the version it declares.
 * Every released version stays accepted (an instance that has not upgraded
 * keeps reporting); an unknown or future version gets a readable message.
 */
export function parseVersionedReport({
  raw,
  schemas = usageReportSchemas,
}: {
  raw: unknown;
  schemas?: ReportSchemas;
}): { ok: true; report: VersionedReport } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Body must be a JSON object." };
  }
  const declared = (raw as Record<string, unknown>).schemaVersion;
  if (
    typeof declared !== "number" ||
    !Number.isInteger(declared) ||
    !Object.hasOwn(schemas, String(declared))
  ) {
    return {
      ok: false,
      error: `Unsupported schemaVersion ${JSON.stringify(declared) ?? "(missing)"}; this endpoint accepts ${acceptedVersions({ schemas })}.`,
    };
  }
  const parsed = schemas[declared]!.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, MAX_ISSUES_REPORTED)
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    return { ok: false, error: `Invalid report. ${issues.join("; ")}` };
  }
  return { ok: true, report: parsed.data };
}

/**
 * Validate a raw request body. Pure: no I/O, the clock is an argument.
 */
export function parseReportBody({
  text,
  now,
  schemas = usageReportSchemas,
}: {
  text: string;
  now: Date;
  schemas?: ReportSchemas;
}): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Body is not valid JSON." };
  }
  const parsed = parseVersionedReport({ raw, schemas });
  if (!parsed.ok) return parsed;
  const { report } = parsed;
  const periodMs = Date.parse(report.periodStart);
  if (periodMs < now.getTime() - MAX_PERIOD_AGE_MS) {
    return { ok: false, error: "periodStart is older than 90 days." };
  }
  if (periodMs > now.getTime() + MAX_PERIOD_FUTURE_MS) {
    return { ok: false, error: "periodStart is in the future." };
  }
  return {
    ok: true,
    report,
    periodStart: new Date(periodMs).toISOString(),
  };
}

/** Max accepted reports per installation per UTC day; the next one is a 429. */
export const MAX_REPORTS_PER_DAY = 2;
/**
 * New installations accepted per UTC day, over all senders. The sender picks
 * the id, so without this limit the stored data could grow at any speed.
 * Installations that reported before are not affected.
 */
export const MAX_NEW_INSTALLATIONS_PER_DAY = 1000;

/** The rate decision for the number of reports already accepted today. */
export function isRateLimited({ acceptedToday }: { acceptedToday: number }): boolean {
  return acceptedToday >= MAX_REPORTS_PER_DAY;
}

/** `YYYY-MM-DD` of a date in UTC. */
export function utcDay({ date }: { date: Date }): string {
  return date.toISOString().slice(0, 10);
}
