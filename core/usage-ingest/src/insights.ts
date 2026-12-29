/**
 * Detailed, UNFOLDED aggregates for the maintainers, served as Prometheus text
 * on the token-protected `GET /v1/metrics` and scraped by a private Checkstack
 * instance. Unlike the public stats there is no k-anonymity folding, but the
 * output is still aggregate only: no installation id, no payload, nothing per
 * installation.
 */
import { z } from "zod";
import { parseStoredReports, type StoredReports } from "./stored-reports";
import { OTHER_KEY, Tally } from "./tally";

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

type Labels = Record<string, string>;

const byValue = (a: Sample, b: Sample) =>
  b.value - a.value || JSON.stringify(a.labels).localeCompare(JSON.stringify(b.labels));

/** Sums amounts for label sets this service defines itself, zero included. */
class Counter {
  private readonly values = new Map<string, Sample>();

  add({ labels, amount = 1 }: { labels: Labels; amount?: number }) {
    const key = JSON.stringify(labels);
    const entry = this.values.get(key) ?? { labels, value: 0 };
    entry.value += amount;
    this.values.set(key, entry);
  }

  samples(): Sample[] {
    return [...this.values.values()].toSorted(byValue);
  }
}

/**
 * Amounts and distinct installations for label values that come from the
 * reports, in bounded memory.
 */
class LabelTally {
  private readonly tally = new Tally();

  /** `labelNames` name the samples whose own labels no longer fit. */
  constructor(private readonly labelNames: string[]) {}

  add({ labels, amount, installation }: { labels: Labels; amount?: number; installation: number }) {
    this.tally.add({ key: JSON.stringify(this.labelNames.map((name) => labels[name] ?? "")), amount, installation });
  }

  totals(): Sample[] {
    return this.samples((entry) => entry.total);
  }

  installations(): Sample[] {
    return this.samples((entry) => entry.installations.size);
  }

  private samples(value: (entry: { total: number; installations: { size: number } }) => number): Sample[] {
    const samples = [...this.tally.entries].map(([key, entry]) => {
      const values = z.array(z.string()).parse(JSON.parse(key));
      return {
        labels: Object.fromEntries(this.labelNames.map((name, index) => [name, values[index] ?? ""])),
        value: value(entry),
      };
    });
    const { other } = this.tally;
    if (other) {
      samples.push({
        labels: Object.fromEntries(this.labelNames.map((name) => [name, OTHER_KEY])),
        value: value(other),
      });
    }
    return samples.toSorted(byValue);
  }
}

/**
 * Build every metric family from the reports of the last 30 days before
 * `until`. Breakdowns use each installation's latest report; usage counters
 * sum the reports of the last 7 days.
 */
export async function aggregateInsights({
  rows,
  until,
}: {
  rows: StoredReports;
  until: Date;
}): Promise<MetricFamily[]> {
  const daysAgo = (days: number) => new Date(until.getTime() - days * DAY_MS).toISOString();
  const windows = ACTIVE_WINDOWS.map((days) => ({ window: `${days}d`, since: daysAgo(days) }));
  const activitySince = daysAgo(INSIGHTS_ACTIVITY_DAYS);

  const active = new Counter();
  for (const { window } of windows) active.add({ labels: { window }, amount: 0 });
  const byVersion = new LabelTally(["version"]);
  const byDeployment = new LabelTally(["deployment"]);
  const byLevel = new LabelTally(["level"]);
  const byRuntime = new LabelTally(["os", "arch"]);
  const byBun = new LabelTally(["bun"]);
  const byInfrastructure = new LabelTally(["key", "value"]);
  const byPlugin = new LabelTally(["plugin"]);
  const bySize = new LabelTally(["size", "bucket"]);
  const thirdParty = new LabelTally(["has_third_party"]);

  const features = new LabelTally(["feature"]);
  const routes = new LabelTally(["route"]);
  const errors = new LabelTally(["kind", "plugin", "error_class", "location"]);
  const navSource = new Counter();
  const iaEvents = new Counter();
  const dropped = new Counter();
  const reportsReceived = new Counter();

  for await (const { report, periodStart, installation, latest } of parseStoredReports({ rows })) {
    if (latest) {
      for (const { window, since } of windows) {
        if (periodStart >= since) active.add({ labels: { window } });
      }
      const { basic } = report;
      byVersion.add({ labels: { version: basic.version }, installation });
      byDeployment.add({ labels: { deployment: basic.deployment }, installation });
      byLevel.add({ labels: { level: report.level }, installation });
      byRuntime.add({ labels: { os: basic.runtime.os, arch: basic.runtime.arch }, installation });
      byBun.add({ labels: { bun: basic.runtime.bun }, installation });
      for (const [key, value] of Object.entries(basic.infrastructure)) {
        byInfrastructure.add({ labels: { key, value }, installation });
      }
      for (const plugin of new Set(basic.plugins.firstParty)) byPlugin.add({ labels: { plugin }, installation });
      for (const [size, bucket] of Object.entries(basic.sizes)) bySize.add({ labels: { size, bucket }, installation });
      thirdParty.add({
        labels: { has_third_party: basic.plugins.thirdPartyCount > 0 ? "true" : "false" },
        installation,
      });
    }

    if (periodStart < activitySince) continue;
    reportsReceived.add({ labels: { level: report.level } });
    if (report.usage) {
      for (const [feature, amount] of Object.entries(report.usage.features)) {
        features.add({ labels: { feature }, amount, installation });
      }
      for (const [route, amount] of Object.entries(report.usage.ia.routeViews)) {
        routes.add({ labels: { route }, amount, installation });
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
        installation,
      });
    }
  }

  const activity = `over the last ${INSIGHTS_ACTIVITY_DAYS} days`;
  const installs = `installations active in the last ${INSIGHTS_ACTIVE_DAYS} days`;
  return [
    { name: "checkstack_usage_active_installations", help: "Installations whose latest report falls in the window.", samples: active.samples() },
    { name: "checkstack_usage_installations_by_version", help: `Checkstack version of ${installs}.`, samples: byVersion.totals() },
    { name: "checkstack_usage_installations_by_deployment", help: `Deployment kind of ${installs}.`, samples: byDeployment.totals() },
    { name: "checkstack_usage_installations_by_level", help: `Reporting level of ${installs}.`, samples: byLevel.totals() },
    { name: "checkstack_usage_installations_by_runtime", help: `Operating system and CPU architecture of ${installs}.`, samples: byRuntime.totals() },
    { name: "checkstack_usage_installations_by_bun", help: `Bun version of ${installs}.`, samples: byBun.totals() },
    { name: "checkstack_usage_installations_by_infrastructure", help: `Cache and queue backends of ${installs}.`, samples: byInfrastructure.totals() },
    { name: "checkstack_usage_installations_by_plugin", help: `First-party plugins installed on ${installs}.`, samples: byPlugin.totals() },
    { name: "checkstack_usage_installations_by_size", help: `Size bucket per size key of ${installs}.`, samples: bySize.totals() },
    { name: "checkstack_usage_installations_by_third_party", help: `Whether ${installs} run any third-party plugin.`, samples: thirdParty.totals() },
    { name: "checkstack_usage_reports", help: `Reports received ${activity}, by level.`, samples: reportsReceived.samples() },
    { name: "checkstack_usage_feature_count", help: `Feature counter totals ${activity}.`, samples: features.totals() },
    { name: "checkstack_usage_feature_installations", help: `Installations that used a feature ${activity}.`, samples: features.installations() },
    { name: "checkstack_usage_page_views", help: `Page views per route ${activity}.`, samples: routes.totals() },
    { name: "checkstack_usage_page_installations", help: `Installations that opened a route ${activity}.`, samples: routes.installations() },
    { name: "checkstack_usage_navigation", help: `Navigations by source ${activity}.`, samples: navSource.samples() },
    { name: "checkstack_usage_ia_events", help: `Legacy redirects and not-found pages ${activity}.`, samples: iaEvents.samples() },
    { name: "checkstack_usage_dropped_keys", help: `Counter or error keys servers had to drop ${activity}.`, samples: dropped.samples() },
    { name: "checkstack_usage_error_count", help: `Error occurrences per fingerprint ${activity}.`, samples: errors.totals() },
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
