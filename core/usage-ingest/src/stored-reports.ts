import { parseVersionedReport, type VersionedReport } from "./validate";

export interface StoredReport {
  installationId: string;
  periodStart: string;
  payload: string;
}

/**
 * Stored reports sorted by installation, then by period (`readReportsInWindow`
 * reads them so). That order is what lets an aggregation hold one installation
 * at a time.
 */
export type StoredReports = Iterable<StoredReport> | AsyncIterable<StoredReport>;

export interface ParsedReport {
  report: VersionedReport;
  periodStart: string;
  /** The number of the installation, counted from 0. */
  installation: number;
  /** The latest report of its installation. */
  latest: boolean;
}

/** Parse stored reports one by one; what does not parse is left out. */
export async function* parseStoredReports({
  rows,
}: {
  rows: StoredReports;
}): AsyncGenerator<ParsedReport> {
  type Previous = Omit<ParsedReport, "latest"> & { id: string };
  let previous: Previous | undefined;
  for await (const row of rows) {
    let json: unknown;
    try {
      json = JSON.parse(row.payload);
    } catch {
      continue;
    }
    // Stored reports may come from any accepted schema version.
    const parsed = parseVersionedReport({ raw: json });
    if (!parsed.ok) continue;
    const next: Previous = {
      id: row.installationId,
      report: parsed.report,
      periodStart: row.periodStart,
      installation: 0,
    };
    if (previous) {
      const latest = previous.id !== next.id;
      next.installation = previous.installation + (latest ? 1 : 0);
      yield { ...previous, latest };
    }
    previous = next;
  }
  if (previous) yield { ...previous, latest: true };
}
