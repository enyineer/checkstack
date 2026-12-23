import type { PluginPart } from "@checkstack/common/host";
import type { CompatCheck } from "./compat";
import type { ManifestCheck } from "./manifest";

/** Every check `doctor` runs. A finding names the one that raised it. */
export type DoctorCheck =
  | ManifestCheck
  | CompatCheck
  | "import"
  | "ai-exposure"
  | "api-docs"
  | "input-bounds"
  | "procedures"
  | "ia-placement"
  | "manage-capabilities"
  | "settings"
  | "capabilities"
  | "config-bounds"
  | "contributions"
  | "contract"
  | "migrations"
  | "dependency-direction";

export interface DoctorFinding {
  check: DoctorCheck;
  /** The npm package the finding is about. */
  package: string;
  message: string;
}

export type DoctorPackage = {
  name: string;
  dir: string;
} & (
  | {
      /** The kind of package this target audits. */
      type: "common" | "backend-api" | "backend" | "frontend";
      single?: false;
    }
  | {
      /** The part of a single-package plugin this target audits. */
      type: PluginPart;
      /**
       * A single-package plugin: its three parts are three targets of one
       * directory, each with its own source directory and entry.
       */
      single: true;
    }
);

export interface DoctorReport {
  /** The directory doctor was pointed at. */
  dir: string;
  packages: DoctorPackage[];
  findings: DoctorFinding[];
}

/** What each check guards, for the report's legend and `--help`. */
export const DOCTOR_CHECK_DESCRIPTIONS: Record<DoctorCheck, string> = {
  manifest: "package.json is valid, its entry points exist, bundle siblings resolve",
  layering: "a single-package plugin's common, backend and frontend parts import in one direction",
  metadata: "the plugin declares its id and display title in code",
  compatibility:
    "checkstack.engines is a bounded range that includes the host release the @checkstack/* dependencies belong to",
  "shared-deps":
    "a frontend plugin's Module Federation singleton dependencies match what the host shares",
  "plugin-id": "package.json checkstack.pluginId matches the id in code",
  import: "the package's modules load",
  "ai-exposure": "every user-facing procedure declares meta.ai",
  "api-docs": "every procedure has valid meta.docs",
  "input-bounds": "every string and array in a procedure input is bounded",
  procedures:
    "an update fills in no defaults, and a delete of a team-scoped resource declares it",
  "ia-placement": "every route has an information-architecture placement",
  "manage-capabilities": "route gates cover the team capability of the types they manage",
  settings: "settings sections are gated on a change-level rule",
  capabilities: "the capability registry is consistent",
  "config-bounds": "strategy, collector and action configs are described and bounded",
  contributions:
    "every definition handed to an extension point has an id of this plugin, once, and calls a method the point has",
  contract:
    "the plugin's contract meets the host's rules, and every team-scoped resource is registered",
  migrations: "the migrations in drizzle/ produce the tables schema.ts declares",
  "dependency-direction":
    "a *-backend-api contract package depends on no *-backend, and a backend or frontend depends on no other plugin's backend or frontend",
};

/** One label per npm package: a single-package plugin is one package of three parts. */
export function describePackages({
  packages,
}: {
  packages: readonly DoctorPackage[];
}): string[] {
  const labels = new Map<string, string[]>();
  for (const pkg of packages) {
    const key = pkg.single ? pkg.name : `${pkg.name} (${pkg.type})`;
    const parts = labels.get(key) ?? [];
    if (pkg.single) parts.push(pkg.type);
    labels.set(key, parts);
  }
  return [...labels].map(([key, parts]) =>
    parts.length > 0 ? `${key} (plugin: ${parts.join(", ")})` : key,
  );
}

/** Render a report for a terminal. */
export function formatReport({ report }: { report: DoctorReport }): string {
  const lines: string[] = [];
  const names = describePackages({ packages: report.packages });
  lines.push(`Checked ${names.length} package(s): ${names.join(", ")}`);
  if (report.findings.length === 0) {
    lines.push("", "No findings. The plugin passes every check.");
    return lines.join("\n");
  }
  const byPackage = new Map<string, DoctorFinding[]>();
  for (const finding of report.findings) {
    const list = byPackage.get(finding.package) ?? [];
    list.push(finding);
    byPackage.set(finding.package, list);
  }
  for (const [name, findings] of byPackage) {
    lines.push("", `${name} (${findings.length})`);
    for (const finding of findings) {
      lines.push(`  - [${finding.check}] ${finding.message}`);
    }
  }
  lines.push(
    "",
    `${report.findings.length} finding(s). Fix them, then run doctor again.`,
  );
  return lines.join("\n");
}
