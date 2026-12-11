/**
 * Pure logic of the dependency-direction guard (see `.claude/rules/dependencies.md`).
 *
 * Dependencies flow from the specific to the general: a PLATFORM package (the
 * cross-cutting mechanisms other plugins plug INTO) must never depend on a
 * DOMAIN package (a concrete capability: catalog, healthcheck, incident, ...),
 * in any of its three flavours (`-common`, `-backend`, `-frontend`). The fix for
 * a violation is never an allowlist entry: invert it with an extension point /
 * slot that the domain plugin fills.
 */

/**
 * Plugin names (the `@checkstack/<name>-(common|backend|frontend)` stem) that
 * form the platform layer. A bare `@checkstack/<name>` (no suffix) is NOT
 * matched: e.g. `@checkstack/satellite` is the satellite agent, which executes
 * checks and legitimately depends on the strategies it runs.
 */
export const PLATFORM_PLUGINS: readonly string[] = [
  "auth",
  "automation",
  "ai",
  "integration",
  "command",
  "status-page",
  "triage",
  "satellite",
  "notification",
  "gitops",
  "secrets",
  "script-packages",
  "telemetry",
  "usage-reporting",
  "problems",
];

/** Plugin names that form the domain layer (concrete capabilities). */
export const DOMAIN_PLUGINS: readonly string[] = [
  "catalog",
  "healthcheck",
  "incident",
  "maintenance",
  "slo",
  "anomaly",
  "dependency",
  "logstream",
  "metricstream",
  "tracestream",
  "announcement",
  // Dashboards owns generic widget extension points, but its content is bound to
  // catalog systems (per-system dashboards, system pickers, the system hub tab),
  // so it sits in the domain layer until those catalog edges are inverted.
  "dashboards",
];

export interface PackageManifest {
  name: string;
  /** Every `@checkstack/*` dependency across dependencies / devDependencies / peerDependencies. */
  dependencies: readonly string[];
}

export interface DependencyViolation {
  from: string;
  to: string;
}

const PLUGIN_PACKAGE = /^@checkstack\/(.+)-(common|backend|frontend)$/;

/** The plugin stem of a package name, or `undefined` if it is not a plugin package. */
export function pluginStem({ name }: { name: string }): string | undefined {
  return PLUGIN_PACKAGE.exec(name)?.[1];
}

/** Every platform -> domain dependency in `packages`, sorted for stable output. */
export function findDependencyDirectionViolations({
  packages,
  platform = PLATFORM_PLUGINS,
  domain = DOMAIN_PLUGINS,
}: {
  packages: readonly PackageManifest[];
  platform?: readonly string[];
  domain?: readonly string[];
}): DependencyViolation[] {
  const platformSet = new Set(platform);
  const domainSet = new Set(domain);
  const violations: DependencyViolation[] = [];
  for (const pkg of packages) {
    const fromStem = pluginStem({ name: pkg.name });
    if (fromStem === undefined || !platformSet.has(fromStem)) continue;
    for (const dependency of pkg.dependencies) {
      const toStem = pluginStem({ name: dependency });
      if (toStem !== undefined && domainSet.has(toStem)) {
        violations.push({ from: pkg.name, to: dependency });
      }
    }
  }
  return violations.toSorted(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );
}

/** A name both lists claim is a classification bug; report each one. */
export function findClassificationConflicts({
  platform = PLATFORM_PLUGINS,
  domain = DOMAIN_PLUGINS,
}: {
  platform?: readonly string[];
  domain?: readonly string[];
} = {}): string[] {
  const domainSet = new Set(domain);
  return platform.filter((name) => domainSet.has(name));
}

export function formatDependencyViolations({
  violations,
}: {
  violations: readonly DependencyViolation[];
}): string {
  if (violations.length === 0) return "Dependency direction OK.";
  const lines = violations.map((v) => `  - ${v.from} -> ${v.to}`);
  return [
    `Dependency direction: ${violations.length} platform -> domain import(s):`,
    ...lines,
    "",
    "A platform package must never depend on a domain package. Invert it: define an",
    "extension point / slot in the platform package and let the domain plugin fill it.",
    "See .claude/rules/dependencies.md.",
  ].join("\n");
}
