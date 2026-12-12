import {
  bucketize,
  FeatureKeySchema,
  levelIncludes,
  MAX_ERROR_FINGERPRINTS,
  MAX_REPORT_MAP_ENTRIES,
  normalizeErrorClass,
  SCHEMA_VERSION,
  UsageReportSchema,
  type Bucket,
  type ErrorFingerprint,
  type ReportLevel,
  type UsageReport,
} from "@checkstack/usage-reporting-common";
import { decodeCounterKey } from "./counter-keys";
import type { BasicFacts } from "./facts";
import {
  createFirstPartyMatcher,
  isCountableRouteId,
  leadingSegment,
  type FirstPartyMatcher,
} from "./first-party";

export interface StoredCounter {
  key: string;
  count: number;
}

export interface StoredError {
  kind: "backend" | "frontend";
  errorClass: string;
  locationHash: string;
  pluginId: string;
  count: number;
}

export interface BuildReportInput {
  level: ReportLevel;
  installationId: string;
  periodStart: Date;
  periodEnd: Date;
  facts: BasicFacts;
  /** Exact collected sizes keyed `<pluginId>.<noun>`; bucketed here. */
  sizes: Record<string, number>;
  /** Point-in-time counts by label (`<pluginId>.<name>.<label>`), usage level. */
  gauges: Record<string, number>;
  /**
   * Labelled metrics whose labels are plugin-owned ids: base key
   * (`<pluginId>.<name>`) -> where third-party labels are folded.
   */
  labelFolds?: ReadonlyMap<string, string>;
  counters: ReadonlyArray<StoredCounter>;
  errors: ReadonlyArray<StoredError>;
}

const add = ({
  into,
  key,
  count,
}: {
  into: Map<string, number>;
  key: string;
  count: number;
}) => {
  into.set(key, (into.get(key) ?? 0) + count);
};

/** Entries sorted by count (desc) then key, capped for the wire. */
const topEntries = ({
  map,
}: {
  map: Map<string, number>;
}): Array<[string, number]> =>
  [...map.entries()]
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_REPORT_MAP_ENTRIES);

const clampCount = (count: number): number =>
  Number.isFinite(count) ? Math.max(0, Math.min(1_000_000_000, Math.trunc(count))) : 0;

/**
 * The key to report for a feature counter, gauge or size, or undefined to drop
 * it. The first segment is the owning plugin and must be first-party. For a
 * labelled metric with plugin-scoped labels, a label owned by a third party
 * is folded into the metric's catch-all label instead of being reported.
 */
export function scopeFeatureKey({
  key,
  firstParty,
  labelFolds,
}: {
  key: string;
  firstParty: FirstPartyMatcher;
  labelFolds: ReadonlyMap<string, string>;
}): string | undefined {
  if (!FeatureKeySchema.safeParse(key).success) return undefined;
  if (!firstParty.isFirstPartyPluginId(leadingSegment({ value: key }))) {
    return undefined;
  }
  const parts = key.split(".");
  if (parts.length < 3) return key;
  const base = `${parts[0]}.${parts[1]}`;
  const fold = labelFolds.get(base);
  if (fold === undefined) return key;
  const label = parts.slice(2).join(".");
  return firstParty.isFirstPartyScoped(label) ? key : `${base}.${fold}`;
}

/**
 * Build the report for one period at one level. PURE: it only reshapes what it
 * is given, and a section above the level is never emitted. The result is
 * parsed with the shared schema, so anything the schema forbids (a key that is
 * not a plugin-scoped id, an exact size) can never leave the instance: invalid
 * entries are dropped BEFORE parsing rather than failing the whole report.
 */
export function buildUsageReport(input: BuildReportInput): UsageReport {
  const { level, facts } = input;
  // Only first-party ids may leave the installation: third-party plugins are
  // a count, so any key, route or error that names one is dropped or folded.
  const firstParty = createFirstPartyMatcher({
    pluginIds: facts.firstPartyPluginIds,
  });
  const labelFolds = input.labelFolds ?? new Map<string, string>();

  const sizes: Record<string, Bucket> = {};
  for (const [key, count] of Object.entries(input.sizes)) {
    if (
      FeatureKeySchema.safeParse(key).success &&
      firstParty.isFirstPartyPluginId(leadingSegment({ value: key }))
    ) {
      sizes[key] = bucketize({ count });
    }
  }

  const report: UsageReport = {
    schemaVersion: SCHEMA_VERSION,
    installationId: input.installationId,
    level,
    periodStart: input.periodStart.toISOString(),
    periodEnd: input.periodEnd.toISOString(),
    basic: {
      version: facts.version,
      deployment: facts.deployment,
      runtime: facts.runtime,
      infrastructure: facts.infrastructure,
      plugins: {
        firstParty: [...new Set(facts.firstPartyPlugins)].toSorted(),
        thirdPartyCount: clampCount(facts.thirdPartyPluginCount),
      },
      sizes,
    },
  };

  if (levelIncludes({ level, atLeast: "usage" })) {
    const features = new Map<string, number>();
    const routeViews = new Map<string, number>();
    const navSource = { sidebar: 0, commandPalette: 0, breadcrumb: 0, link: 0, other: 0 };
    let legacyRedirects = 0;
    let notFound = 0;
    let dropped = 0;

    for (const counter of input.counters) {
      const decoded = decodeCounterKey({ stored: counter.key });
      if (decoded === undefined) continue;
      const count = clampCount(counter.count);
      switch (decoded.kind) {
        case "feature": {
          const key = scopeFeatureKey({ key: decoded.key, firstParty, labelFolds });
          if (key !== undefined) add({ into: features, key, count });
          break;
        }
        case "route": {
          if (isCountableRouteId({ routeId: decoded.routeId, firstParty })) {
            add({ into: routeViews, key: decoded.routeId, count });
          }
          break;
        }
        case "nav": {
          navSource[decoded.source] += count;
          break;
        }
        case "legacyRedirect": {
          legacyRedirects += count;
          break;
        }
        case "notFound": {
          notFound += count;
          break;
        }
        case "dropped": {
          dropped += count;
          break;
        }
      }
    }
    for (const [key, count] of Object.entries(input.gauges)) {
      const scoped = scopeFeatureKey({ key, firstParty, labelFolds });
      if (scoped !== undefined) {
        add({ into: features, key: scoped, count: clampCount(count) });
      }
    }

    report.usage = {
      features: Object.fromEntries(topEntries({ map: features })),
      ia: {
        routeViews: Object.fromEntries(topEntries({ map: routeViews })),
        navSource: {
          sidebar: clampCount(navSource.sidebar),
          commandPalette: clampCount(navSource.commandPalette),
          breadcrumb: clampCount(navSource.breadcrumb),
          link: clampCount(navSource.link),
          other: clampCount(navSource.other),
        },
        legacyRedirects: clampCount(legacyRedirects),
        notFound: clampCount(notFound),
      },
      // Omitted at 0 so a report without drops is identical to before.
      ...(dropped > 0 ? { dropped: clampCount(dropped) } : {}),
    };
  }

  if (levelIncludes({ level, atLeast: "errors" })) {
    const merged = new Map<string, ErrorFingerprint>();
    for (const stored of input.errors) {
      const error: ErrorFingerprint = {
        ...stored,
        errorClass: normalizeErrorClass({ name: stored.errorClass }),
        pluginId: firstParty.isFirstPartyPluginId(stored.pluginId)
          ? stored.pluginId
          : "unknown",
      };
      const key = [error.kind, error.errorClass, error.locationHash, error.pluginId].join("|");
      const existing = merged.get(key);
      const count = clampCount(error.count);
      if (existing) existing.count += count;
      else merged.set(key, { ...error, count });
    }
    report.errors = {
      fingerprints: [...merged.values()]
        .toSorted((a, b) => b.count - a.count)
        .slice(0, MAX_ERROR_FINGERPRINTS),
    };
  }

  return UsageReportSchema.parse(report);
}
