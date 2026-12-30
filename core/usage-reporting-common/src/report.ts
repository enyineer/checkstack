/**
 * The usage report: the versioned, anonymous payload an opted-in instance
 * sends once a day. This module depends on `zod` ONLY so the ingest Worker can
 * import the exact same schema (`@checkstack/usage-reporting-common/report`)
 * without pulling in React, oRPC or any Node-only module.
 *
 * Privacy contract (user docs: reference/usage-reporting): no user ids, emails,
 * names, free text, URLs, hostnames, IPs, entity names, config values or stack
 * traces. Sizes are bucketed, never exact. Counter keys come from closed
 * vocabularies (ids), never from user-supplied strings.
 */
import { z } from "zod";
import { ROUTE_ID_PATTERN } from "./route-id";

/**
 * The payload schema version. Bumps when a CATEGORY is added: that is what
 * makes an instance that opted in earlier ask its admin again.
 */
export const SCHEMA_VERSION = 1;

/**
 * When an instance sends its daily report, in UTC. The backend schedules its
 * job from this, and the ingest Worker's snapshot cron is pinned (by a test)
 * to run AFTER it, so a snapshot always sees the complete day.
 */
export const REPORT_SEND_TIME_UTC = { hour: 3, minute: 7 } as const;

/** What an admin can choose. Cumulative: each level includes the previous. */
export const USAGE_REPORTING_LEVELS = [
  "off",
  "basic",
  "usage",
  "errors",
] as const;
export const UsageReportingLevelSchema = z.enum(USAGE_REPORTING_LEVELS);
export type UsageReportingLevel = z.infer<typeof UsageReportingLevelSchema>;

/** The levels a report can carry (a report is never sent at `off`). */
export const REPORT_LEVELS = ["basic", "usage", "errors"] as const;
export const ReportLevelSchema = z.enum(REPORT_LEVELS);
export type ReportLevel = z.infer<typeof ReportLevelSchema>;

const LEVEL_RANK: Record<UsageReportingLevel, number> = {
  off: 0,
  basic: 1,
  usage: 2,
  errors: 3,
};

/** True when `level` includes everything `atLeast` collects. */
export function levelIncludes({
  level,
  atLeast,
}: {
  level: UsageReportingLevel;
  atLeast: UsageReportingLevel;
}): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[atLeast];
}

/**
 * Every category a report can contain, with a one-line human description. The
 * consent UI renders from this, so the dialog can never drift from the payload.
 */
export const USAGE_REPORT_CATEGORIES = [
  {
    id: "basic",
    level: "basic",
    title: "Basic",
    description:
      "A random installation id, the Checkstack version, how it is deployed (Docker, Kubernetes or other), the runtime (Bun version, OS, CPU architecture), the cache and queue backends, rough cluster size, the built-in plugins in use, and size ranges for systems, health checks, users and teams.",
    since: 1,
  },
  {
    id: "usage",
    level: "usage",
    title: "Feature usage",
    description:
      "Basic, plus counters for which features are used (for example health checks by type, incidents opened, automation runs, AI tool calls by tool name) and which pages are visited, by page id only.",
    since: 1,
  },
  {
    id: "errors",
    level: "errors",
    title: "Errors",
    description:
      "Feature usage, plus error fingerprints: the error class, the plugin and a hash of the code location. Never the message, the stack trace or any data.",
    since: 1,
  },
] as const;

// ---------------------------------------------------------------------------
// Buckets
// ---------------------------------------------------------------------------

/** Size buckets: counts are never reported exactly. */
export const SIZE_BUCKETS = [
  "0",
  "1-10",
  "11-50",
  "51-200",
  "201-1000",
  "1001+",
] as const;
export const BucketSchema = z.enum(SIZE_BUCKETS);
export type Bucket = z.infer<typeof BucketSchema>;

/** Map an exact count to its size bucket. Negative or NaN counts are `0`. */
export function bucketize({ count }: { count: number }): Bucket {
  if (!Number.isFinite(count) || count <= 0) return "0";
  if (count <= 10) return "1-10";
  if (count <= 50) return "11-50";
  if (count <= 200) return "51-200";
  if (count <= 1000) return "201-1000";
  return "1001+";
}

// ---------------------------------------------------------------------------
// Closed vocabularies
// ---------------------------------------------------------------------------

/** Where a page view came from. A closed set, never a user string. */
export const NAV_SOURCES = [
  "sidebar",
  "commandPalette",
  "breadcrumb",
  "link",
  "other",
] as const;
export const NavSourceSchema = z.enum(NAV_SOURCES);
export type NavSource = z.infer<typeof NavSourceSchema>;

/** The id the app shell reports for the Home page (`/`). */
export const HOME_ROUTE_ID = "home" as const;

/**
 * Pages the app shell renders itself, with no plugin route behind them, so
 * they have no `<pluginId>.<routeName>` id. A closed list of fixed words:
 * nothing in it can carry user text.
 */
export const SHELL_ROUTE_IDS = [HOME_ROUTE_ID] as const;

/** True for a `<pluginId>.<routeName>` id or one of the closed shell ids. */
export function isReportableRouteId({ routeId }: { routeId: string }): boolean {
  return (
    routeId.length <= 100 &&
    (ROUTE_ID_PATTERN.test(routeId) ||
      (SHELL_ROUTE_IDS as readonly string[]).includes(routeId))
  );
}

/** A `<pluginId>.<routeName>` id or a closed shell id, bounded in length. */
export const RouteIdSchema = z
  .string()
  .max(100)
  .refine((routeId) => isReportableRouteId({ routeId }), {
    message: "Expected a <pluginId>.<routeName> route id or a shell page id",
  });

/**
 * A feature counter key: `<pluginId>.<counter>` with an optional id-like
 * label segment (e.g. `healthcheck.configurations.http`).
 */
export const FEATURE_KEY_PATTERN = /^[a-z0-9-]+\.[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_:.-]+)?$/;
export const FeatureKeySchema = z.string().max(160).regex(FEATURE_KEY_PATTERN);

/** The most distinct keys one report may carry per map (defense in depth). */
export const MAX_REPORT_MAP_ENTRIES = 500;
/** The most error fingerprints one report may carry. */
export const MAX_ERROR_FINGERPRINTS = 200;

const boundedRecord = <V extends z.ZodType>({
  key,
  value,
}: {
  key: z.ZodType<string>;
  value: V;
}) =>
  z
    .record(key, value)
    .refine((record) => Object.keys(record).length <= MAX_REPORT_MAP_ENTRIES, {
      message: `at most ${MAX_REPORT_MAP_ENTRIES} entries`,
    });

/** A first-party package name, e.g. `@checkstack/catalog-backend`. */
export const PACKAGE_NAME_PATTERN = /^@checkstack\/[a-z0-9-]{1,64}$/;

const CountSchema = z.number().int().min(0).max(1_000_000_000);

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

export const DEPLOYMENT_KINDS = ["docker", "kubernetes", "other"] as const;
export const DeploymentKindSchema = z.enum(DEPLOYMENT_KINDS);
export type DeploymentKind = z.infer<typeof DeploymentKindSchema>;

/**
 * The only error classes a report may carry: built-in and well-known names.
 * A plugin-defined error class name could identify a third-party plugin, so
 * anything else is reported as `Error`.
 */
export const ERROR_CLASS_ALLOWLIST = [
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "EvalError",
  "URIError",
  "AggregateError",
  "ORPCError",
  "ZodError",
  "AbortError",
  "TimeoutError",
  "DOMException",
  "NonError",
] as const;
export const ErrorClassSchema = z.enum(ERROR_CLASS_ALLOWLIST);
export type ErrorClass = z.infer<typeof ErrorClassSchema>;

/** Reduce any error constructor name to the allowlist (else `Error`). */
export function normalizeErrorClass({ name }: { name: unknown }): ErrorClass {
  const parsed = ErrorClassSchema.safeParse(name);
  return parsed.success ? parsed.data : "Error";
}

/** A plugin id: lowercase, digits and hyphens. */
export const PLUGIN_ID_PATTERN = /^[a-z0-9-]{1,64}$/;

export const ErrorFingerprintSchema = z.object({
  kind: z.enum(["backend", "frontend"]),
  /** The error constructor name, e.g. `TypeError`. Never the message. */
  errorClass: ErrorClassSchema,
  /** sha256 of `file:function` of the top in-repo frame, 16 hex chars. */
  locationHash: z.string().length(16).regex(/^[0-9a-f]{16}$/),
  /** The owning plugin id, or `unknown`. */
  pluginId: z.string().min(1).max(64).regex(PLUGIN_ID_PATTERN),
  count: CountSchema,
});
export type ErrorFingerprint = z.infer<typeof ErrorFingerprintSchema>;

/** `1.0.0`, `1.2.3-rc.1`, `1.0.0+build.5` or a bare tag such as `main`. */
export const VERSION_PATTERN =
  /^(?:\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?|[a-z][a-z0-9._-]{0,19})$/;

/** `process.platform` values; anything else is `unknown`. */
export const RUNTIME_OS_VALUES = [
  "aix",
  "android",
  "cygwin",
  "darwin",
  "freebsd",
  "haiku",
  "linux",
  "netbsd",
  "openbsd",
  "sunos",
  "win32",
  "unknown",
] as const;
export const RuntimeOsSchema = z.enum(RUNTIME_OS_VALUES);
export type RuntimeOs = z.infer<typeof RuntimeOsSchema>;

/** `process.arch` values; anything else is `unknown`. */
export const RUNTIME_ARCH_VALUES = [
  "arm",
  "arm64",
  "ia32",
  "loong64",
  "mips",
  "mipsel",
  "ppc",
  "ppc64",
  "riscv64",
  "s390",
  "s390x",
  "x64",
  "unknown",
] as const;
export const RuntimeArchSchema = z.enum(RUNTIME_ARCH_VALUES);
export type RuntimeArch = z.infer<typeof RuntimeArchSchema>;

/**
 * The built-in queue and cache backends, the only backend ids a report names.
 * Any other id comes from an installed plugin, whose name could identify an
 * organization.
 */
export const KNOWN_BACKEND_IDS = {
  queue: ["bullmq", "memory"],
  cache: ["memory", "redis"],
} as const;

/** A backend id (cache/queue plugin id) or `other`. */
export const INFRASTRUCTURE_VALUE_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const INFRASTRUCTURE_KEY_PATTERN = /^[a-z][a-zA-Z0-9]{0,39}$/;

export const BasicSectionSchema = z.object({
  /** The platform release version, e.g. `1.0.0`. */
  version: z.string().regex(VERSION_PATTERN),
  deployment: DeploymentKindSchema,
  runtime: z.object({
    /** A semver, or `unknown`. */
    bun: z.string().regex(VERSION_PATTERN),
    os: RuntimeOsSchema,
    arch: RuntimeArchSchema,
  }),
  /**
   * Cache/queue backend ids, e.g. `{ queue: "bullmq", cache: "redis" }`.
   * Instances send only {@link KNOWN_BACKEND_IDS}, else `other`.
   */
  infrastructure: boundedRecord({
    key: z.string().regex(INFRASTRUCTURE_KEY_PATTERN),
    value: z.string().regex(INFRASTRUCTURE_VALUE_PATTERN),
  }),
  plugins: z.object({
    /** First-party plugin package names only. */
    firstParty: z
      .array(z.string().regex(PACKAGE_NAME_PATTERN))
      .max(MAX_REPORT_MAP_ENTRIES),
    /** Third-party plugins are a count: their names could identify an org. */
    thirdPartyCount: CountSchema,
  }),
  /** Bucketed sizes keyed `<pluginId>.<noun>`, e.g. `catalog.systems`. */
  sizes: boundedRecord({ key: FeatureKeySchema, value: BucketSchema }),
});

export const UsageSectionSchema = z.object({
  /** Feature counters keyed `<pluginId>.<counter>[.<label>]`. */
  features: boundedRecord({ key: FeatureKeySchema, value: CountSchema }),
  ia: z.object({
    routeViews: boundedRecord({ key: RouteIdSchema, value: CountSchema }),
    navSource: z.object({
      sidebar: CountSchema,
      commandPalette: CountSchema,
      breadcrumb: CountSchema,
      link: CountSchema,
      other: CountSchema,
    }),
    legacyRedirects: CountSchema,
    notFound: CountSchema,
  }),
  /**
   * How many counter or error keys this instance had to drop (a per-day key
   * cap or a full buffer) while the period was collected. Optional: older
   * instances do not send it, older ingest Workers ignore it. Omitted when 0.
   */
  dropped: CountSchema.optional(),
});

export const ErrorsSectionSchema = z.object({
  fingerprints: z.array(ErrorFingerprintSchema).max(MAX_ERROR_FINGERPRINTS),
});

/** Schema version 1 of the report. Frozen once released. */
export const UsageReportSchemaV1 = z.object({
  schemaVersion: z.literal(1),
  /** Random UUID v4, generated once. Never derived from anything. */
  installationId: z.string().uuid(),
  level: ReportLevelSchema,
  /** The day covered. */
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  basic: BasicSectionSchema,
  usage: UsageSectionSchema.optional(),
  errors: ErrorsSectionSchema.optional(),
});

/**
 * The CURRENT report schema (what this release builds and sends). Adding a
 * category means: add `UsageReportSchemaV2`, point this alias at it, bump
 * `SCHEMA_VERSION`, register it in `usageReportSchemas` and add it to
 * `AnyUsageReportSchema`. Older versions stay registered so the ingest Worker
 * keeps accepting reports from instances that have not upgraded yet.
 */
export const UsageReportSchema = UsageReportSchemaV1;
export type UsageReport = z.infer<typeof UsageReportSchema>;

/** Every schema version the ingest endpoint accepts, by `schemaVersion`. */
export const usageReportSchemas = {
  1: UsageReportSchemaV1,
} as const;

/** Any accepted version of a report (a discriminated union on `schemaVersion`). */
export const AnyUsageReportSchema = z.discriminatedUnion("schemaVersion", [
  UsageReportSchemaV1,
]);
export type AnyUsageReport = z.infer<typeof AnyUsageReportSchema>;

/** The default ingest endpoint. Overridable with an env var (tests, staging). */
export const DEFAULT_USAGE_REPORT_ENDPOINT =
  "https://usage.checkstack.dev/v1/report";
