import {
  SCHEMA_VERSION,
  USAGE_REPORT_CATEGORIES,
  levelIncludes,
  type AnyUsageReport,
  type ReportLevel,
  type UsageReport,
  type UsageReportingLevel,
  type UsageReportingStatus,
} from "@checkstack/usage-reporting-common";
import {
  needsDecision,
  parseReleaseMajor,
  resolveEffectiveLevel,
} from "./consent";
import type { UsageReportingEnv } from "./env";
import type { BasicFacts } from "./facts";
import { buildUsageReport } from "./report-builder";
import { utcDay, type UsageRecorder } from "./recorder";
import type { UsageMetricsRegistry } from "./extension-point";

/** A contributed collector that takes longer is abandoned for this report. */
const COLLECT_TIMEOUT_MS = 10_000;
const collectSignal = () => AbortSignal.timeout(COLLECT_TIMEOUT_MS);
import type { UsageStore } from "./store";

export interface UsageReportingService {
  /** The level this instance reports at right now, and who decided it. */
  getEffective(): Promise<{
    level: UsageReportingLevel;
    source: "admin" | "environment";
  }>;
  getStatus(props: { canDecide: boolean }): Promise<UsageReportingStatus>;
  setLevel(props: {
    level: UsageReportingLevel;
    canDecide: boolean;
  }): Promise<
    | { ok: true; status: UsageReportingStatus }
    | { ok: false; reason: "environment" }
  >;
  /**
   * The report that would be sent now (today so far). With `level` it is built
   * as if that level were active (nothing changes); without it the current
   * level is used and `null` is returned while that is `off`.
   */
  previewReport(props?: { level?: ReportLevel }): Promise<UsageReport | null>;
  getLastReport(): Promise<{
    report: AnyUsageReport | null;
    sentAt: string | null;
    status: string | null;
  }>;
  /** Build the report for one finished UTC day (used by the daily job). */
  buildReportForDay(props: {
    day: string;
    level: ReportLevel;
  }): Promise<UsageReport>;
}

export function createUsageReportingService({
  store,
  env,
  releaseVersion,
  registry,
  loadFacts,
  recorder,
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
  onCollectError,
}: {
  store: UsageStore;
  env: UsageReportingEnv;
  releaseVersion: string;
  registry: UsageMetricsRegistry;
  loadFacts: () => Promise<BasicFacts>;
  recorder: Pick<UsageRecorder, "setLevel">;
  now?: () => Date;
  newId?: () => string;
  onCollectError?: (props: { what: string; error: unknown }) => void;
}): UsageReportingService {
  const releaseMajor = parseReleaseMajor({ version: releaseVersion });

  const readState = () => store.ensureState({ newInstallationId: newId() });

  const toStatus = async ({
    canDecide,
  }: {
    canDecide: boolean;
  }): Promise<UsageReportingStatus> => {
    const state = await readState();
    const { level, source } = resolveEffectiveLevel({
      state,
      envOverride: env.override,
    });
    return {
      level,
      source,
      needsDecision:
        canDecide &&
        needsDecision({ state, envOverride: env.override, releaseMajor }),
      schemaVersion: SCHEMA_VERSION,
      categories: USAGE_REPORT_CATEGORIES.map((category) => ({ ...category })),
      contributedMetrics: registry.metrics(),
      lastReportAt: state.lastReportAt?.toISOString() ?? null,
      lastReportStatus: state.lastReportStatus ?? null,
    };
  };

  /** Run every contributed collector; one failing never spoils the report. */
  const collectMetrics = async ({ level }: { level: ReportLevel }) => {
    const sizes: Record<string, number> = {};
    const gauges: Record<string, number> = {};
    await Promise.all(
      registry.sizes().map(async ({ key, level: metricLevel, collect }) => {
        if (!levelIncludes({ level, atLeast: metricLevel })) return;
        try {
          sizes[key] = await collect({ signal: collectSignal() });
        } catch (error) {
          onCollectError?.({ what: `size metric ${key}`, error });
        }
      }),
    );
    if (levelIncludes({ level, atLeast: "usage" })) {
      await Promise.all(
        registry.gauges().map(async ({ prefix, collect, allows }) => {
          try {
            const byLabel = await collect({ signal: collectSignal() });
            for (const [label, count] of Object.entries(byLabel)) {
              // A label is an id from a closed vocabulary, never free text:
              // the platform pattern AND the metric's own allow-list.
              if (!allows(label)) continue;
              gauges[`${prefix}.${label}`] = count;
            }
          } catch (error) {
            onCollectError?.({ what: `gauge ${prefix}`, error });
          }
        }),
      );
    }
    return { sizes, gauges };
  };

  const buildFor = async ({
    level,
    day,
    periodEnd,
  }: {
    level: ReportLevel;
    day: string;
    periodEnd: Date;
  }): Promise<UsageReport> => {
    const state = await readState();
    const [facts, metrics, counters, errors] = await Promise.all([
      loadFacts(),
      collectMetrics({ level }),
      levelIncludes({ level, atLeast: "usage" })
        ? store.readCounters({ day })
        : Promise.resolve([]),
      levelIncludes({ level, atLeast: "errors" })
        ? store.readErrors({ day })
        : Promise.resolve([]),
    ]);
    return buildUsageReport({
      level,
      installationId: state.installationId,
      periodStart: new Date(`${day}T00:00:00.000Z`),
      periodEnd,
      facts,
      sizes: metrics.sizes,
      gauges: metrics.gauges,
      labelFolds: registry.labelFolds(),
      counters,
      errors,
    });
  };

  return {
    async getEffective() {
      const state = await readState();
      return resolveEffectiveLevel({ state, envOverride: env.override });
    },

    getStatus: toStatus,

    async setLevel({ level, canDecide }) {
      if (env.override !== undefined) return { ok: false, reason: "environment" };
      const at = now();
      await readState();
      await store.saveDecision({
        level,
        decidedAt: at,
        acknowledgedSchemaVersion: SCHEMA_VERSION,
        declinedAtMajor: level === "off" ? releaseMajor : undefined,
      });
      recorder.setLevel({ level });
      return { ok: true, status: await toStatus({ canDecide }) };
    },

    async previewReport(props) {
      const level =
        props?.level ??
        resolveEffectiveLevel({
          state: await readState(),
          envOverride: env.override,
        }).level;
      if (level === "off") return null;
      const at = now();
      return buildFor({ level, day: utcDay({ date: at }), periodEnd: at });
    },

    async getLastReport() {
      const state = await readState();
      return {
        report: state.lastReportPayload ?? null,
        sentAt: state.lastReportAt?.toISOString() ?? null,
        status: state.lastReportStatus ?? null,
      };
    },

    async buildReportForDay({ day, level }) {
      const next = new Date(`${day}T00:00:00.000Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      return buildFor({ level, day, periodEnd: next });
    },
  };
}
