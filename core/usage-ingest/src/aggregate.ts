import { parseStoredReports, type StoredReports } from "./stored-reports";
import {
  K_ANONYMITY_THRESHOLD,
  mergeEntry,
  newEntry,
  OTHER_KEY,
  Tally,
  type TallyEntry,
} from "./tally";

/** The window an installation counts as active in. */
export const ACTIVE_WINDOW_DAYS = 30;
const TOP_LIST_SIZE = 25;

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
  tally,
  threshold = K_ANONYMITY_THRESHOLD,
  limit = TOP_LIST_SIZE,
}: {
  tally: Tally;
  threshold?: number;
  limit?: number;
}): TotalEntry[] {
  const kept: TotalEntry[] = [];
  const folded: TallyEntry[] = tally.other ? [tally.other] : [];
  const sorted = [...tally.entries].toSorted(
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
      folded.push(value);
    }
  }
  const [other, ...rest] = folded;
  if (other) {
    for (const entry of rest) mergeEntry({ into: other, from: entry });
    kept.push({
      key: OTHER_KEY,
      total: other.total,
      installations: other.installations.size,
    });
  }
  return kept;
}

/**
 * Aggregate stored reports into the public stats. The caller supplies every
 * report whose period falls in the active window. Breakdowns use each
 * installation's LATEST report; feature and route totals sum every report in
 * the window.
 */
export async function aggregateReports({
  rows,
  generatedAt,
}: {
  rows: StoredReports;
  generatedAt: string;
}): Promise<Stats> {
  let activeInstallations = 0;
  const features = new Tally();
  const routes = new Tally();
  const versions = new Tally();
  const deployments = new Tally();
  const levels = new Tally();
  const plugins = new Tally();
  // Keyed by size key and bucket together, so one limit covers all of them.
  const sizeBuckets = new Tally();

  for await (const { report, installation, latest } of parseStoredReports({ rows })) {
    for (const [key, amount] of Object.entries(report.usage?.features ?? {})) {
      features.add({ key, amount, installation });
    }
    for (const [key, amount] of Object.entries(
      report.usage?.ia.routeViews ?? {},
    )) {
      routes.add({ key, amount, installation });
    }
    if (!latest) continue;
    activeInstallations++;
    versions.add({ key: report.basic.version, installation });
    deployments.add({ key: report.basic.deployment, installation });
    levels.add({ key: report.level, installation });
    for (const key of new Set(report.basic.plugins.firstParty)) {
      plugins.add({ key, installation });
    }
    for (const [sizeKey, bucket] of Object.entries(report.basic.sizes)) {
      sizeBuckets.add({ key: `${bucket}:${sizeKey}`, installation });
    }
  }

  const sizes = new Map<string, Map<string, TallyEntry>>();
  for (const [key, entry] of sizeBuckets.entries) {
    // A bucket (`11-50`) never contains the separator.
    const separator = key.indexOf(":");
    const sizeKey = key.slice(separator + 1);
    const buckets = sizes.get(sizeKey) ?? new Map<string, TallyEntry>();
    buckets.set(key.slice(0, separator), entry);
    sizes.set(sizeKey, buckets);
  }

  // A size dimension seen by fewer than the threshold installations is itself
  // identifying (a rare key). Those dimensions are published as ONE number, the
  // installations that reported any of them, with no name and no bucket: a sum
  // over dimensions would count one installation several times and could pass
  // the threshold alone.
  const sizeStats: Record<string, BreakdownEntry[]> = {};
  const rare = newEntry();
  if (sizeBuckets.other) mergeEntry({ into: rare, from: sizeBuckets.other });
  for (const [sizeKey, buckets] of [...sizes.entries()].toSorted((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const counts = new Map(
      [...buckets].map(([bucket, entry]) => [bucket, entry.total]),
    );
    const installations = [...counts.values()].reduce((a, b) => a + b, 0);
    if (installations < K_ANONYMITY_THRESHOLD) {
      for (const entry of buckets.values()) {
        mergeEntry({ into: rare, from: entry });
      }
      continue;
    }
    sizeStats[sizeKey] = foldSmallBuckets({ counts });
  }
  if (rare.installations.size >= K_ANONYMITY_THRESHOLD) {
    sizeStats[OTHER_KEY] = [
      { key: OTHER_KEY, installations: rare.installations.size },
    ];
  }

  return {
    generatedAt,
    windowDays: ACTIVE_WINDOW_DAYS,
    activeInstallations,
    versions: foldSmallBuckets({ counts: versions.totals() }),
    deployments: foldSmallBuckets({ counts: deployments.totals() }),
    levels: foldSmallBuckets({ counts: levels.totals() }),
    plugins: foldSmallBuckets({ counts: plugins.totals() }),
    sizes: sizeStats,
    features: foldSmallTotals({ tally: features }),
    routes: foldSmallTotals({ tally: routes }),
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
