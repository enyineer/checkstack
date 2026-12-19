import { parseVersionedReport, type VersionedReport } from "./validate";

/** Every breakdown bucket seen by fewer installations is folded into "other". */
export const K_ANONYMITY_THRESHOLD = 5;
export const OTHER_KEY = "other";
/** The window an installation counts as active in. */
export const ACTIVE_WINDOW_DAYS = 30;
const TOP_LIST_SIZE = 25;

export interface StoredReport {
  installationId: string;
  periodStart: string;
  payload: string;
}

export interface BreakdownEntry {
  key: string;
  installations: number;
}
export interface TotalEntry {
  key: string;
  total: number;
  installations: number;
}

export interface Stats {
  generatedAt: string;
  windowDays: number;
  activeInstallations: number;
  versions: BreakdownEntry[];
  deployments: BreakdownEntry[];
  levels: BreakdownEntry[];
  plugins: BreakdownEntry[];
  /** size key (e.g. `catalog.systems`) to its bucket distribution */
  sizes: Record<string, BreakdownEntry[]>;
  features: TotalEntry[];
  routes: TotalEntry[];
}

/**
 * Fold every bucket below the threshold into one `"other"` entry, then sort by
 * size (largest first, `"other"` last). Pure.
 */
export function foldSmallBuckets({
  counts,
  threshold = K_ANONYMITY_THRESHOLD,
}: {
  counts: Map<string, number>;
  threshold?: number;
}): BreakdownEntry[] {
  const kept: BreakdownEntry[] = [];
  let other = 0;
  for (const [key, installations] of counts) {
    if (installations >= threshold && key !== OTHER_KEY) {
      kept.push({ key, installations });
    } else {
      other += installations;
    }
  }
  const sorted = kept.toSorted(
    (a, b) => b.installations - a.installations || a.key.localeCompare(b.key),
  );
  return other > 0 ? [...sorted, { key: OTHER_KEY, installations: other }] : sorted;
}

/** Same folding for total-bearing lists, keeping only the top entries. */
export function foldSmallTotals({
  entries,
  threshold = K_ANONYMITY_THRESHOLD,
  limit = TOP_LIST_SIZE,
}: {
  entries: Map<string, { total: number; installations: Set<string> }>;
  threshold?: number;
  limit?: number;
}): TotalEntry[] {
  const kept: TotalEntry[] = [];
  const otherInstalls = new Set<string>();
  let otherTotal = 0;
  const sorted = [...entries.entries()].toSorted(
    (a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]),
  );
  for (const [key, value] of sorted) {
    if (value.installations.size >= threshold && kept.length < limit) {
      kept.push({
        key,
        total: value.total,
        installations: value.installations.size,
      });
    } else {
      otherTotal += value.total;
      for (const id of value.installations) otherInstalls.add(id);
    }
  }
  if (otherTotal > 0) {
    kept.push({
      key: OTHER_KEY,
      total: otherTotal,
      installations: otherInstalls.size,
    });
  }
  return kept;
}

function increment({ map, key }: { map: Map<string, number>; key: string }) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function addTotal({
  map,
  key,
  amount,
  installationId,
}: {
  map: Map<string, { total: number; installations: Set<string> }>;
  key: string;
  amount: number;
  installationId: string;
}) {
  if (amount <= 0) return;
  const entry = map.get(key) ?? { total: 0, installations: new Set<string>() };
  entry.total += amount;
  entry.installations.add(installationId);
  map.set(key, entry);
}

/**
 * Aggregate stored reports into the public stats. The caller supplies every
 * report whose period falls in the active window. Breakdowns use each
 * installation's LATEST report; feature and route totals sum every report in
 * the window. Pure.
 */
export function aggregateReports({
  rows,
  generatedAt,
}: {
  rows: StoredReport[];
  generatedAt: string;
}): Stats {
  const latest = new Map<string, VersionedReport & { periodStart: string }>();
  const featureTotals = new Map<
    string,
    { total: number; installations: Set<string> }
  >();
  const routeTotals = new Map<
    string,
    { total: number; installations: Set<string> }
  >();

  for (const row of rows) {
    let json: unknown;
    try {
      json = JSON.parse(row.payload);
    } catch {
      continue;
    }
    // Stored reports may come from any accepted schema version.
    const parsed = parseVersionedReport({ raw: json });
    if (!parsed.ok) continue;
    const report = parsed.report;
    const id = row.installationId;
    const current = latest.get(id);
    if (!current || row.periodStart > current.periodStart) {
      latest.set(id, { ...report, periodStart: row.periodStart });
    }
    for (const [key, amount] of Object.entries(report.usage?.features ?? {})) {
      addTotal({ map: featureTotals, key, amount, installationId: id });
    }
    for (const [key, amount] of Object.entries(
      report.usage?.ia.routeViews ?? {},
    )) {
      addTotal({ map: routeTotals, key, amount, installationId: id });
    }
  }

  const versions = new Map<string, number>();
  const deployments = new Map<string, number>();
  const levels = new Map<string, number>();
  const plugins = new Map<string, number>();
  const sizes = new Map<string, Map<string, number>>();

  for (const report of latest.values()) {
    increment({ map: versions, key: report.basic.version });
    increment({ map: deployments, key: report.basic.deployment });
    increment({ map: levels, key: report.level });
    for (const plugin of new Set(report.basic.plugins.firstParty)) {
      increment({ map: plugins, key: plugin });
    }
    for (const [sizeKey, bucket] of Object.entries(report.basic.sizes)) {
      const buckets = sizes.get(sizeKey) ?? new Map<string, number>();
      increment({ map: buckets, key: bucket });
      sizes.set(sizeKey, buckets);
    }
  }

  // A size dimension seen by fewer than the threshold installations is itself
  // identifying (a rare key), so it folds into one "other" dimension.
  const sizeStats: Record<string, BreakdownEntry[]> = {};
  const otherSizes = new Map<string, number>();
  for (const [sizeKey, buckets] of [...sizes.entries()].toSorted((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const installations = [...buckets.values()].reduce((a, b) => a + b, 0);
    if (installations < K_ANONYMITY_THRESHOLD) {
      for (const [bucket, n] of buckets) {
        otherSizes.set(bucket, (otherSizes.get(bucket) ?? 0) + n);
      }
      continue;
    }
    sizeStats[sizeKey] = foldSmallBuckets({ counts: buckets });
  }
  if (otherSizes.size > 0) {
    sizeStats[OTHER_KEY] = foldSmallBuckets({
      counts: otherSizes,
      threshold: 0,
    });
  }

  return {
    generatedAt,
    windowDays: ACTIVE_WINDOW_DAYS,
    activeInstallations: latest.size,
    versions: foldSmallBuckets({ counts: versions }),
    deployments: foldSmallBuckets({ counts: deployments }),
    levels: foldSmallBuckets({ counts: levels }),
    plugins: foldSmallBuckets({ counts: plugins }),
    sizes: sizeStats,
    features: foldSmallTotals({ entries: featureTotals }),
    routes: foldSmallTotals({ entries: routeTotals }),
  };
}

export interface DailyStatRow {
  day: string;
  metric: string;
  key: string;
  value: number;
}

/** Flatten stats into `daily_stats` rows for a day. Pure. */
export function statsToDailyRows({
  day,
  stats,
}: {
  day: string;
  stats: Stats;
}): DailyStatRow[] {
  const rows: DailyStatRow[] = [ 
    { day, metric: "active_installations", key: "total", value: stats.activeInstallations }];
  const breakdown = (metric: string, entries: BreakdownEntry[]) => {
    for (const entry of entries) {
      rows.push({ day, metric, key: entry.key, value: entry.installations });
    }
  };
  breakdown("version", stats.versions);
  breakdown("deployment", stats.deployments);
  breakdown("level", stats.levels);
  breakdown("plugin", stats.plugins);
  for (const [sizeKey, entries] of Object.entries(stats.sizes)) {
    breakdown(`size:${sizeKey}`, entries);
  }
  for (const [metric, entries] of [
    ["feature", stats.features],
    ["route", stats.routes],
  ] as const) {
    for (const entry of entries) {
      rows.push({ day, metric: `${metric}_total`, key: entry.key, value: entry.total }, { day, metric: `${metric}_installations`, key: entry.key, value: entry.installations });
    }
  }
  return rows;
}
