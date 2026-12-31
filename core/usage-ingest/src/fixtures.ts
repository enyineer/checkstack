import type { UsageReport } from "@checkstack/usage-reporting-common/report";

export const NOW = new Date("2026-12-09T12:00:00.000Z");

export function makeReport({
  installationId = "11111111-1111-4111-8111-111111111111",
  periodStart = "2026-12-08T00:00:00.000Z",
  version = "1.0.0",
  deployment = "docker",
  level = "usage",
  features = { "healthcheck.runs": 10 },
  routeViews = { "catalog.systems": 3 },
  firstParty = ["@checkstack/catalog-backend"],
}: {
  installationId?: string;
  periodStart?: string;
  version?: string;
  deployment?: "docker" | "kubernetes" | "other";
  level?: "basic" | "usage" | "errors";
  features?: Record<string, number>;
  routeViews?: Record<string, number>;
  firstParty?: string[];
} = {}): UsageReport {
  return {
    schemaVersion: 1,
    installationId,
    level,
    periodStart,
    periodEnd: "2026-12-09T00:00:00.000Z",
    basic: {
      version,
      deployment,
      runtime: { bun: "1.4.4", os: "linux", arch: "x64" },
      infrastructure: { queue: "bullmq" },
      plugins: { firstParty, thirdPartyCount: 0 },
      sizes: { "catalog.systems": "11-50" },
    },
    usage: {
      features,
      ia: {
        routeViews,
        navSource: { sidebar: 1, commandPalette: 0, breadcrumb: 0, link: 0, other: 0 },
        legacyRedirects: 0,
        notFound: 0,
      },
    },
  };
}

/** A deterministic UUID v4 for installation number `n`. */
export function installationUuid({ n }: { n: number }): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}
