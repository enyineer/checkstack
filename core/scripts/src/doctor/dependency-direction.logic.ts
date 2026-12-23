import { APP_DOC_SLUGS, docsUrl } from "@checkstack/common/docs-links";

/**
 * Pure logic of the dependency-direction guard (see `.claude/rules/dependencies.md`).
 *
 * One implementation serves three callers: the monorepo CI guard
 * (`scripts/check-dependency-direction.ts`), the ESLint rules
 * (`scripts/eslint-rules/`) and `checkstack-scripts doctor`, which audits
 * plugins OUTSIDE the monorepo with {@link findExternalPluginViolations}
 * (classified by package suffix and scope, not by the lists below).
 *
 * Dependencies flow from the specific to the general: a PLATFORM package (the
 * cross-cutting mechanisms other plugins plug INTO) must never depend on a
 * DOMAIN package (a concrete capability: catalog, healthcheck, incident, ...),
 * in any of its three flavours (`-common`, `-backend`, `-frontend`). The fix for
 * a violation is never an allowlist entry: invert it with an extension point /
 * slot that the domain plugin fills.
 *
 * Second rule (same layer): a DOMAIN plugin's `*-frontend` must not depend on
 * ANOTHER domain plugin's `*-frontend`. Frontends are the leaves of the graph;
 * what two domain plugins share lives in a `*-common` (a slot definition, a pure
 * helper, a hook over the plugin's own contract) or on a platform frontend.
 *
 * Third rule (same layer): a DOMAIN plugin's `*-backend` must not depend on
 * ANOTHER domain plugin's `*-backend`. Backends are leaves too; what two domain
 * backends share (extension points, hooks, contributor interfaces, entity kind
 * ids) lives in the owner's `*-backend-api` CONTRACT package, which any domain
 * backend may depend on.
 *
 * Fourth rule: a contract package (`*-backend-api`) is implementation-free, so
 * it must not depend on any `*-backend` (or `*-frontend`).
 *
 * Fifth rule (the foundation layer): the packages every plugin compiles against
 * (`backend-api`, `frontend-api`, `common`, `ui`) sit BELOW every plugin and
 * must not depend on any DOMAIN package, in any flavour. They carry no domain
 * vocabulary: a domain contract (health-check strategies, say) lives in the
 * owning plugin's `*-backend-api` / `*-common`, never in the foundation. Plugin
 * stems in these packages' names do not need the name pattern: the foundation
 * is an explicit list ({@link FOUNDATION_PACKAGES}).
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
  // Platform blob storage: streamed, content-addressed objects on pluggable
  // adapters (S3-compatible, local folder, Postgres). Features such as script
  // packages and speech models keep their files in it, never the reverse.
  "storage",
  "telemetry",
  "usage-reporting",
  "problems",
  // The voice platform (call flows, the interpreter, TTS and voice provider
  // extension points). The on-call domain plugin uses it, never the reverse.
  "voice",
  // The update check and the outbound proxy for calls to the public internet.
  // Platform mechanisms: usage-reporting and updates depend on the proxy.
  "updates",
  "outbound-proxy",
  // The generic embed widget platform: it owns the versioned widget vocabulary
  // and the read procedures any host (Backstage, a dashboard, an external
  // embed) resolves against. Domain plugins contribute widgets to it.
  "embed",
  // Shell and infrastructure plugins: they host what other plugins contribute
  // (settings pages, navigation, tips, signals, the theme, queues, caches, API
  // docs, the plugin manager, the About page) and name no domain.
  "about",
  "api-docs",
  "cache",
  "navigation",
  "pluginmanager",
  "queue",
  "settings",
  "signal",
  "theme",
  "tips",
  // Shared test helpers: every package may use them, so they import no domain.
  "test-utils",
];

/**
 * The foundation layer: packages every plugin (platform and domain alike)
 * compiles against. They have no `<stem>-<flavour>` name, so the plugin lists
 * cannot see them; this explicit list is what makes the guard see them. A
 * foundation package must not depend on a DOMAIN package (see
 * {@link findFoundationViolations}).
 */
export const FOUNDATION_PACKAGES: readonly string[] = [
  "@checkstack/backend-api",
  "@checkstack/frontend-api",
  "@checkstack/common",
  "@checkstack/ui",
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
  // Dashboards is a domain feature: its content is bound to catalog systems
  // (per-system dashboards, system pickers, the system hub tab). The widget
  // extension points it owns are filled by peer domain plugins, which is a
  // same-layer dependency.
  "dashboards",
  // The home dashboard shell (`dashboard-frontend`) renders catalog, health,
  // incident and maintenance content.
  "dashboard",
  "k8s-events",
  // On-call is a domain feature: schedules and escalation policies are attached
  // to catalog systems, groups and teams, and it contributes "My tasks" to triage.
  "oncall",
];

/**
 * Every `core/<stem>-(common|backend|frontend)` stem must be classified in
 * exactly one of the two lists (packages under `plugins/` are domain by their
 * location). An unclassified stem would silently escape the guard.
 */
export function findUnclassifiedPlugins({
  stems,
  platform = PLATFORM_PLUGINS,
  domain = DOMAIN_PLUGINS,
}: {
  stems: readonly string[];
  platform?: readonly string[];
  domain?: readonly string[];
}): string[] {
  const known = new Set([...platform, ...domain]);
  return [...new Set(stems)].filter((stem) => !known.has(stem)).toSorted();
}

export interface PackageManifest {
  name: string;
  /** Every `@checkstack/*` dependency across dependencies / devDependencies / peerDependencies. */
  dependencies: readonly string[];
  /**
   * Repo-relative directory (`core/foo-frontend`, `plugins/bar-frontend`).
   * Packages under `plugins/` are domain by their location, whatever their name.
   */
  directory?: string;
  /**
   * `checkstack.type` of the package. `plugin` is a SINGLE-package plugin: one
   * package whose parts are the `./common`, `./backend` and `./frontend`
   * entry points, so its name has no `-backend` / `-frontend` suffix.
   */
  type?: string;
  /**
   * Module specifiers the package's sources import (`@acme/widget/backend`),
   * audited beside `dependencies`. A single-package plugin is only visible
   * through them: its package.json names the package, the import names the part.
   */
  imports?: readonly string[];
}

export interface DependencyViolation {
  from: string;
  to: string;
}

const PLUGIN_PACKAGE =
  /^@checkstack\/(.+)-(common|backend-api|backend|frontend)$/;

/** The flavours a plugin ships its packages in. */
export type PluginFlavour = "common" | "backend-api" | "backend" | "frontend";

/**
 * The plugin stem of a package name, or `undefined` if it is not a plugin
 * package. A contract package (`@checkstack/catalog-backend-api`) carries the
 * stem of the plugin that owns it (`catalog`).
 */
export function pluginStem({ name }: { name: string }): string | undefined {
  return PLUGIN_PACKAGE.exec(name)?.[1];
}

/** Which flavour of a plugin `name` is, or `undefined` if it is not a plugin package. */
export function pluginFlavour({
  name,
}: {
  name: string;
}): PluginFlavour | undefined {
  const flavour = PLUGIN_PACKAGE.exec(name)?.[2];
  return flavour === undefined ? undefined : (flavour as PluginFlavour);
}

/** Whether `name` is a backend contract package (`*-backend-api`). */
export function isContractPackage({ name }: { name: string }): boolean {
  return pluginFlavour({ name }) === "backend-api";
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

/**
 * Every foundation -> domain dependency in `packages`, sorted for stable output.
 * A dependency is on a domain package when its plugin stem is in the domain
 * list, or the package lives under `plugins/` (domain by location) and is a
 * plugin package. `foundation` defaults to {@link FOUNDATION_PACKAGES}.
 */
export function findFoundationViolations({
  packages,
  foundation = FOUNDATION_PACKAGES,
  domain = DOMAIN_PLUGINS,
}: {
  packages: readonly PackageManifest[];
  foundation?: readonly string[];
  domain?: readonly string[];
}): DependencyViolation[] {
  const foundationSet = new Set(foundation);
  const domainSet = new Set(domain);
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const isDomainDependency = (name: string): boolean => {
    const stem = pluginStem({ name });
    if (stem === undefined) return false;
    return (
      domainSet.has(stem) ||
      (byName.get(name)?.directory?.startsWith("plugins/") ?? false)
    );
  };
  const violations: DependencyViolation[] = [];
  for (const pkg of packages) {
    if (!foundationSet.has(pkg.name)) continue;
    for (const dependency of pkg.dependencies) {
      if (isDomainDependency(dependency)) {
        violations.push({ from: pkg.name, to: dependency });
      }
    }
  }
  return violations.toSorted(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );
}

/**
 * Whether `pkg` is a domain plugin package: its stem is in the domain list, or
 * it lives under `plugins/` (those are concrete capabilities by location).
 */
export function isDomainPackage({
  pkg,
  domain = DOMAIN_PLUGINS,
}: {
  pkg: Pick<PackageManifest, "name" | "directory">;
  domain?: readonly string[];
}): boolean {
  const stem = pluginStem({ name: pkg.name });
  if (stem === undefined) return false;
  return domain.includes(stem) || (pkg.directory?.startsWith("plugins/") ?? false);
}

/**
 * Every domain `<flavour>` -> OTHER domain `<flavour>` dependency in `packages`
 * (flavour `frontend` or `backend`), sorted for stable output. Depending on a
 * domain plugin's `*-common` or `*-backend-api`, a platform package or a
 * foundation package is fine.
 */
function findDomainLeafViolations({
  packages,
  isDomain,
  suffix,
}: {
  packages: readonly PackageManifest[];
  isDomain: (pkg: Pick<PackageManifest, "name" | "directory">) => boolean;
  suffix: "-frontend" | "-backend";
}): DependencyViolation[] {
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const isDomainLeaf = (pkg: Pick<PackageManifest, "name" | "directory">) =>
    pkg.name.endsWith(suffix) && isDomain(pkg);
  const violations: DependencyViolation[] = [];
  for (const pkg of packages) {
    if (!isDomainLeaf(pkg)) continue;
    for (const dependency of pkg.dependencies) {
      if (dependency === pkg.name || !dependency.endsWith(suffix)) continue;
      // An unknown package (not in the workspace list) is classified by name only.
      const target = byName.get(dependency) ?? { name: dependency };
      if (isDomainLeaf(target)) {
        violations.push({ from: pkg.name, to: dependency });
      }
    }
  }
  return violations.toSorted(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );
}

/**
 * Every domain `*-frontend` -> OTHER domain `*-frontend` dependency in
 * `packages`. Depending on a domain plugin's `*-common`, a platform frontend,
 * `frontend-api` or `ui` is fine.
 */
export function findDomainFrontendViolations({
  packages,
  domain = DOMAIN_PLUGINS,
}: {
  packages: readonly PackageManifest[];
  domain?: readonly string[];
}): DependencyViolation[] {
  return findDomainLeafViolations({
    packages,
    isDomain: (pkg) => isDomainPackage({ pkg, domain }),
    suffix: "-frontend",
  });
}

/**
 * Every domain `*-backend` -> OTHER domain `*-backend` dependency in
 * `packages`. Depending on a domain plugin's `*-common` or `*-backend-api`
 * contract package, a platform backend, `backend-api` or `common` is fine.
 */
export function findDomainBackendViolations({
  packages,
  domain = DOMAIN_PLUGINS,
}: {
  packages: readonly PackageManifest[];
  domain?: readonly string[];
}): DependencyViolation[] {
  return findDomainLeafViolations({
    packages,
    isDomain: (pkg) => isDomainPackage({ pkg, domain }),
    suffix: "-backend",
  });
}

/**
 * Every contract package (`*-backend-api`) -> any `*-backend` / `*-frontend`
 * dependency in `packages`, sorted for stable output. A contract package holds
 * extension points, hooks, interfaces and constants only, so it never depends on
 * an implementation.
 */
export function findContractViolations({
  packages,
}: {
  packages: readonly PackageManifest[];
}): DependencyViolation[] {
  const violations: DependencyViolation[] = [];
  for (const pkg of packages) {
    if (!isContractPackage({ name: pkg.name })) continue;
    for (const dependency of pkg.dependencies) {
      const flavour = pluginFlavour({ name: dependency });
      if (flavour === "backend" || flavour === "frontend") {
        violations.push({ from: pkg.name, to: dependency });
      }
    }
  }
  return violations.toSorted(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );
}

export type ExternalViolationRule = "contract" | "backend" | "frontend";

export interface ExternalDependencyViolation extends DependencyViolation {
  rule: ExternalViolationRule;
}

const ANY_SCOPE_PLUGIN_PACKAGE =
  /^(?:(@[^/]+)\/)?(.+)-(common|backend-api|backend|frontend)$/;

/**
 * The entry points of a single-package plugin (`checkstack.type: "plugin"`):
 * `@acme/widget/backend` is the backend part of the package `@acme/widget`.
 * `common` is a part too, but a leaf any plugin may import, so only the other
 * two are classified here.
 */
const SINGLE_PACKAGE_PART = /^(@[^/]+)\/([^/]+)\/(backend|frontend)(?:\/.*)?$/;

interface ParsedPackage {
  scope: string | undefined;
  stem: string;
  flavour: PluginFlavour;
}

function parseAnyScopePackage({
  name,
}: {
  name: string;
}): ParsedPackage | undefined {
  // A package name, or a specifier into one (`@acme/widget-backend/plugin-metadata`).
  const segments = name.split("/");
  const packageName = (name.startsWith("@") ? segments.slice(0, 2) : segments.slice(0, 1)).join("/");
  const match = ANY_SCOPE_PLUGIN_PACKAGE.exec(packageName);
  if (match) {
    return {
      scope: match[1],
      stem: match[2]!,
      flavour: match[3] as PluginFlavour,
    };
  }
  // A part of a single-package plugin: the specifier names the part.
  const single = SINGLE_PACKAGE_PART.exec(name);
  if (single) {
    return {
      scope: single[1],
      stem: single[2]!,
      flavour: single[3] as PluginFlavour,
    };
  }
  return undefined;
}

/** The parts of an audited package that can depend on another plugin's parts. */
function partsOf({
  pkg,
}: {
  pkg: PackageManifest;
}): readonly PluginFlavour[] {
  if (pkg.type === "plugin") return ["backend", "frontend"];
  const parsed = parseAnyScopePackage({ name: pkg.name });
  return parsed ? [parsed.flavour] : [];
}

/**
 * The dependency rules for a plugin that lives OUTSIDE the monorepo (a
 * third-party plugin, in any npm scope), where the `DOMAIN_PLUGINS` list cannot
 * apply. Packages are classified by their suffix and scope:
 *
 * - an external plugin is a DOMAIN plugin, so its `*-backend` / `*-frontend`
 *   must not depend on ANY other plugin's `*-backend` / `*-frontend` unless that
 *   one is a first-party PLATFORM plugin (`@checkstack/<platform>-backend`);
 *   it depends on a core domain plugin's `*-common` or `*-backend-api` instead;
 * - its `*-backend-api` contract package must not depend on any `*-backend` or
 *   `*-frontend`.
 *
 * Sorted for stable output.
 */
export function findExternalPluginViolations({
  packages,
  platform = PLATFORM_PLUGINS,
}: {
  packages: readonly PackageManifest[];
  platform?: readonly string[];
}): ExternalDependencyViolation[] {
  const platformSet = new Set(platform);
  const isPlatform = (name: string): boolean => {
    const parsed = parseAnyScopePackage({ name });
    return (
      parsed !== undefined &&
      parsed.scope === "@checkstack" &&
      platformSet.has(parsed.stem)
    );
  };
  const violations: ExternalDependencyViolation[] = [];
  for (const pkg of packages) {
    const parts = partsOf({ pkg });
    if (parts.length === 0) continue;
    const dependencies = new Set([
      ...pkg.dependencies,
      ...(pkg.imports ?? []),
    ]);
    for (const dependency of dependencies) {
      // The package's own parts (`@acme/widget/backend` from `@acme/widget`).
      if (dependency === pkg.name || dependency.startsWith(`${pkg.name}/`)) {
        continue;
      }
      const to = parseAnyScopePackage({ name: dependency });
      if (to === undefined) continue;
      for (const part of parts) {
        if (
          part === "backend-api" &&
          (to.flavour === "backend" || to.flavour === "frontend")
        ) {
          violations.push({ from: pkg.name, to: dependency, rule: "contract" });
        } else if (
          (part === "backend" || part === "frontend") &&
          to.flavour === part &&
          !isPlatform(dependency)
        ) {
          violations.push({ from: pkg.name, to: dependency, rule: part });
        }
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

/** Where the rules are explained for people without this repository. */
const DEPENDENCY_DOCS = docsUrl({ slug: APP_DOC_SLUGS.dependencyDirection });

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
    `See ${DEPENDENCY_DOCS}.`,
  ].join("\n");
}

export function formatDomainFrontendViolations({
  violations,
}: {
  violations: readonly DependencyViolation[];
}): string {
  if (violations.length === 0) return "Domain frontend isolation OK.";
  const lines = violations.map((v) => `  - ${v.from} -> ${v.to}`);
  return [
    `Domain frontend isolation: ${violations.length} domain frontend -> domain frontend dependency(ies):`,
    ...lines,
    "",
    "A domain plugin's *-frontend must not depend on another domain plugin's *-frontend.",
    "Move what it needs into the owning plugin's *-common (a slot definition, a pure",
    "helper, a hook over its contract), or have the other plugin fill a slot the first",
    `one renders. See ${DEPENDENCY_DOCS}.`,
  ].join("\n");
}

export function formatDomainBackendViolations({
  violations,
}: {
  violations: readonly DependencyViolation[];
}): string {
  if (violations.length === 0) return "Domain backend isolation OK.";
  const lines = violations.map((v) => `  - ${v.from} -> ${v.to}`);
  return [
    `Domain backend isolation: ${violations.length} domain backend -> domain backend dependency(ies):`,
    ...lines,
    "",
    "A domain plugin's *-backend must not depend on another domain plugin's *-backend.",
    "Move what it needs (an extension point, a hook, a contributor interface, an entity",
    "kind id) into the owner's *-backend-api contract package and depend on that.",
    `See ${DEPENDENCY_DOCS}.`,
  ].join("\n");
}

export function formatFoundationViolations({
  violations,
}: {
  violations: readonly DependencyViolation[];
}): string {
  if (violations.length === 0) return "Foundation layer OK.";
  const lines = violations.map((v) => `  - ${v.from} -> ${v.to}`);
  return [
    `Foundation layer: ${violations.length} foundation -> domain dependency(ies):`,
    ...lines,
    "",
    "backend-api, frontend-api, common and ui sit below every plugin and must not depend",
    "on a domain package. Move the domain contract into the owning plugin's *-backend-api",
    `or *-common and import it from there. See ${DEPENDENCY_DOCS}.`,
  ].join("\n");
}

export function formatContractViolations({
  violations,
}: {
  violations: readonly DependencyViolation[];
}): string {
  if (violations.length === 0) return "Contract packages OK.";
  const lines = violations.map((v) => `  - ${v.from} -> ${v.to}`);
  return [
    `Contract packages: ${violations.length} *-backend-api -> implementation dependency(ies):`,
    ...lines,
    "",
    "A *-backend-api contract package must stay implementation-free: it may depend on",
    "backend-api, common and *-common packages, never on a *-backend or *-frontend.",
    `See ${DEPENDENCY_DOCS}.`,
  ].join("\n");
}
