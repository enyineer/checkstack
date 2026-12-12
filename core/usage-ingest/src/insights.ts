/**
 * Detailed, UNFOLDED aggregates for the maintainers, served as Prometheus text
 * on the token-protected `GET /v1/metrics` and scraped by a private Checkstack
 * instance. Unlike the public stats there is no k-anonymity folding, but the
 * output is still aggregate only: no installation id, no payload, nothing per
 * installation. Pure.
 */
import type { StoredReport } from "./aggregate";
import { parseVersionedReport, type VersionedReport } from "./validate";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Installations count as active when they reported in this window. */
export const INSIGHTS_ACTIVE_DAYS = 30;
/** Usage counters (features, pages, errors) are summed over this window. */
export const INSIGHTS_ACTIVITY_DAYS = 7;
/** Shorter activity windows reported next to the 30-day count. */
const ACTIVE_WINDOWS = [1, 7, 30] as const;

export interface Sample {
  labels: Record<string, string>;
  value: number;
}

export interface MetricFamily {
  name: string;
  help: string;
  samples: Sample[];
}

class Counter {
  private readonly values = new Map<string, { labels: Record<string, string>; value: number }>();

  add({ labels, amount = 1 }: { labels: Record<string, string>; amount?: number }) {
    const key = JSON.stringify(Object.entries(labels).toSorted(([a], [b]) => a.localeCompare(b)));
    const entry = this.values.get(key) ?? { labels, value: 0 };
    entry.value += amount;
    this.values.set(key, entry);
  }

  samples(): Sample[] {
    return [...this.values.values()].toSorted(
      (a, b) => b.value - a.value || JSON.stringify(a.labels).localeCompare(JSON.stringify(b.labels)),
    );
  }
}

/** Counts a value and the distinct installations that reported it. */
class Tally {
  readonly total = new Counter();
  private readonly installs = new Map<string, { labels: Record<string, string>; ids: Set<string> }>();

  add({ labels, amount, installationId }: { labels: Record<string, string>; amount: number; installationId: string }) {
    if (amount <= 0) return;
    this.total.add({ labels, amount });
    const key = JSON.stringify(Object.entries(labels).toSorted(([a], [b]) => a.localeCompare(b)));
    const entry = this.installs.get(key) ?? { labels, ids: new Set<string>() };
    entry.ids.add(installationId);
    this.installs.set(key, entry);
  }

  installations(): Sample[] {
    return [...this.installs.values()]
      .map(({ labels, ids }) => ({ labels, value: ids.size }))
      .toSorted((a, b) => b.value - a.value || JSON.stringify(a.labels).localeCompare(JSON.stringify(b.labels)));
  }
}

type Parsed = VersionedReport & { periodStart: string; installationId: string };

function parseRows({ rows }: { rows: StoredReport[] }): Parsed[] {
  const parsed: Parsed[] = [];
  for (const row of rows) {
    let json: unknown;
    try {
      json = JSON.parse(row.payload);
    } catch {
      continue;
    }
    const result = parseVersionedReport({ raw: json });
    if (!result.ok) continue;
    parsed.push({ ...result.report, periodStart: row.periodStart, installationId: row.installationId });
  }
  return parsed;
}

/**
 * Build every metric family from the reports of the last 30 days before
 * `until`. Breakdowns use each installation's latest report; usage counters
 * sum the reports of the last 7 days.
 */
export function aggregateInsights({
  rows,
  until,
}: {
  rows: StoredReport[];
  until: Date;
}): MetricFamily[] {
  const reports = parseRows({ rows });
  const latest = new Map<string, Parsed>();
  for (const report of reports) {
    const current = latest.get(report.installationId);
    if (!current || report.periodStart > current.periodStart) latest.set(report.installationId, report);
  }

  const active = new Counter();
  for (const days of ACTIVE_WINDOWS) {
    const since = new Date(until.getTime() - days * DAY_MS).toISOString();
    let count = 0;
    for (const report of latest.values()) if (report.periodStart >= since) count++;
    active.add({ labels: { window: `${days}d` }, amount: count });
  }

  const byVersion = new Counter();
  const byDeployment = new Counter();
  const byLevel = new Counter();
  const byRuntime = new Counter();
  const byBun = new Counter();
  const byInfrastructure = new Counter();
  const byPlugin = new Counter();
  const bySize = new Counter();
  const thirdParty = new Counter();
  for (const report of latest.values()) {
    const { basic } = report;
    byVersion.add({ labels: { version: basic.version } });
    byDeployment.add({ labels: { deployment: basic.deployment } });
    byLevel.add({ labels: { level: report.level } });
    byRuntime.add({ labels: { os: basic.runtime.os, arch: basic.runtime.arch } });
    byBun.add({ labels: { bun: basic.runtime.bun } });
    for (const [key, value] of Object.entries(basic.infrastructure)) {
      byInfrastructure.add({ labels: { key, value } });
    }
    for (const plugin of new Set(basic.plugins.firstParty)) byPlugin.add({ labels: { plugin } });
    for (const [size, bucket] of Object.entries(basic.sizes)) bySize.add({ labels: { size, bucket } });
    thirdParty.add({
      labels: { has_third_party: basic.plugins.thirdPartyCount > 0 ? "true" : "false" },
    });
  }

  const activitySince = new Date(until.getTime() - INSIGHTS_ACTIVITY_DAYS * DAY_MS).toISOString();
  const recent = reports.filter((report) => report.periodStart >= activitySince);
  const features = new Tally();
  const routes = new Tally();
  const navSource = new Counter();
  const iaEvents = new Counter();
  const dropped = new Counter();
  const errors = new Tally();
  const reportsReceived = new Counter();
  for (const report of recent) {
    const id = report.installationId;
    reportsReceived.add({ labels: { level: report.level } });
    if (report.usage) {
      for (const [feature, amount] of Object.entries(report.usage.features)) {
        features.add({ labels: { feature }, amount, installationId: id });
      }
      for (const [route, amount] of Object.entries(report.usage.ia.routeViews)) {
        routes.add({ labels: { route }, amount, installationId: id });
      }
      for (const [source, amount] of Object.entries(report.usage.ia.navSource)) {
        navSource.add({ labels: { source }, amount });
      }
      iaEvents.add({ labels: { event: "legacy_redirect" }, amount: report.usage.ia.legacyRedirects });
      iaEvents.add({ labels: { event: "not_found" }, amount: report.usage.ia.notFound });
      dropped.add({ labels: {}, amount: report.usage.dropped ?? 0 });
    }
    for (const fingerprint of report.errors?.fingerprints ?? []) {
      errors.add({
        labels: {
          kind: fingerprint.kind,
          plugin: fingerprint.pluginId,
          error_class: fingerprint.errorClass,
          location: fingerprint.locationHash,
        },
        amount: fingerprint.count,
        installationId: id,
      });
    }
  }

  const activity = `over the last ${INSIGHTS_ACTIVITY_DAYS} days`;
  const installs = `installations active in the last ${INSIGHTS_ACTIVE_DAYS} days`;
  return [
    { name: "checkstack_usage_active_installations", help: "Installations whose latest report falls in the window.", samples: active.samples() },
    { name: "checkstack_usage_installations_by_version", help: `Checkstack version of ${installs}.`, samples: byVersion.samples() },
    { name: "checkstack_usage_installations_by_deployment", help: `Deployment kind of ${installs}.`, samples: byDeployment.samples() },
    { name: "checkstack_usage_installations_by_level", help: `Reporting level of ${installs}.`, samples: byLevel.samples() },
    { name: "checkstack_usage_installations_by_runtime", help: `Operating system and CPU architecture of ${installs}.`, samples: byRuntime.samples() },
    { name: "checkstack_usage_installations_by_bun", help: `Bun version of ${installs}.`, samples: byBun.samples() },
    { name: "checkstack_usage_installations_by_infrastructure", help: `Cache and queue backends of ${installs}.`, samples: byInfrastructure.samples() },
    { name: "checkstack_usage_installations_by_plugin", help: `First-party plugins installed on ${installs}.`, samples: byPlugin.samples() },
    { name: "checkstack_usage_installations_by_size", help: `Size bucket per size key of ${installs}.`, samples: bySize.samples() },
    { name: "checkstack_usage_installations_by_third_party", help: `Whether ${installs} run any third-party plugin.`, samples: thirdParty.samples() },
    { name: "checkstack_usage_reports", help: `Reports received ${activity}, by level.`, samples: reportsReceived.samples() },
    { name: "checkstack_usage_feature_count", help: `Feature counter totals ${activity}.`, samples: features.total.samples() },
    { name: "checkstack_usage_feature_installations", help: `Installations that used a feature ${activity}.`, samples: features.installations() },
    { name: "checkstack_usage_page_views", help: `Page views per route ${activity}.`, samples: routes.total.samples() },
    { name: "checkstack_usage_page_installations", help: `Installations that opened a route ${activity}.`, samples: routes.installations() },
    { name: "checkstack_usage_navigation", help: `Navigations by source ${activity}.`, samples: navSource.samples() },
    { name: "checkstack_usage_ia_events", help: `Legacy redirects and not-found pages ${activity}.`, samples: iaEvents.samples() },
    { name: "checkstack_usage_dropped_keys", help: `Counter or error keys instances had to drop ${activity}.`, samples: dropped.samples() },
    { name: "checkstack_usage_error_count", help: `Error occurrences per fingerprint ${activity}.`, samples: errors.total.samples() },
    { name: "checkstack_usage_error_installations", help: `Installations that hit an error fingerprint ${activity}.`, samples: errors.installations() },
  ];
}

function escapeLabel({ value }: { value: string }): string {
  return value.replaceAll("\\", String.raw`\\`).replaceAll('"', String.raw`\"`).replaceAll("\n", String.raw`\n`);
}

/** Prometheus text exposition (version 0.0.4), every family a gauge. */
export function renderPrometheus({ families }: { families: MetricFamily[] }): string {
  const lines: string[] = [];
  for (const family of families) {
    lines.push(`# HELP ${family.name} ${family.help}`, `# TYPE ${family.name} gauge`);
    for (const sample of family.samples) {
      const labels = Object.entries(sample.labels)
        .map(([key, value]) => `${key}="${escapeLabel({ value })}"`)
        .join(",");
      lines.push(`${family.name}${labels ? `{${labels}}` : ""} ${sample.value}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Compare two strings in time independent of where they differ. */
export function timingSafeEqual({ a, b }: { a: string; b: string }): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}
