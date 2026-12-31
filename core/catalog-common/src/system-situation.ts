import { z } from "zod";
import { ResourceIdSchema, statusKindSchema } from "@checkstack/common";

/**
 * The system hub's read model: what is going on with ONE system right now
 * (`getSystemSituation`) and what changed recently (`getSystemActivity`).
 *
 * catalog OWNS these shapes; the domain plugins (health checks, incidents,
 * maintenance, dependencies, SLOs, anomalies) fill them through catalog-
 * backend's `systemHubExtensionPoint`, and catalog-backend reads the platform
 * sources (status pages, automation runs, GitOps syncs) through their own
 * contracts. The status vocabulary is the shared {@link statusKindSchema}
 * (`up | degraded | down | maintenance | nodata | paused`), so the hub, Home
 * and the favicon rank problems the same way (`worstStatus`).
 */

/** Status of the system, an environment, or one failing item. */
export const SystemDisplayStatusSchema = statusKindSchema;
export type SystemDisplayStatus = z.infer<typeof SystemDisplayStatusSchema>;

/** What kind of thing is failing (drives the icon and the banner wording). */
export const SystemFailingKindSchema = z.enum([
  "check",
  "slo",
  "anomaly",
  "dependency",
  "stream",
]);

/**
 * One failing item (a check, a breaching SLO, an active anomaly, ...).
 * `lastResult` is ONE line, already masked by the owning plugin (never a raw
 * secret-bearing payload).
 */
export const SystemFailingItemSchema = z.object({
  /** Contributing source id, e.g. `"healthcheck"`. */
  sourceId: z.string(),
  kind: SystemFailingKindSchema,
  /** The item's own id (configuration id, objective id, ...). */
  id: z.string(),
  name: z.string(),
  status: SystemDisplayStatusSchema,
  /** When the item entered `status`; null = unknown. */
  since: z.date().nullable(),
  /**
   * Where it fails from, e.g. 3 of 3 regions. null = not location-based.
   * `labels` are the failing locations' display labels.
   */
  locations: z
    .object({
      failing: z.number().int().min(0),
      total: z.number().int().min(0),
      labels: z.array(z.string()),
    })
    .nullable(),
  /** One-line, masked summary of the newest failing result ("HTTP 503"). */
  lastResult: z.string().max(200).nullable(),
  lastResultAt: z.date().nullable(),
  /** App-relative link to the item, when there is a page for it. */
  href: z.string().nullable(),
});
export type SystemFailingItem = z.infer<typeof SystemFailingItemSchema>;

/** An open incident linked to the system. */
export const SystemSituationIncidentSchema = z.object({
  id: z.string(),
  /** Human reference, e.g. `INC-208`. */
  reference: z.string(),
  title: z.string(),
  status: z.string(),
  /**
   * The reader-facing word for `status` ("Identified"). Optional so a
   * contributor that has no wording can omit it; surfaces then fall back to
   * a sentence-cased status, never the raw enum.
   */
  statusLabel: z.string().optional(),
  severity: z.string(),
  /** Whether this incident currently forces the system's health status. */
  forcesStatus: z.boolean(),
  /** Time of the newest update (or creation when there is none yet). */
  lastUpdateAt: z.date().nullable(),
  href: z.string(),
});
export type SystemSituationIncident = z.infer<
  typeof SystemSituationIncidentSchema
>;

/** An active or upcoming maintenance window for the system. */
export const SystemSituationMaintenanceSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  startsAt: z.date(),
  endsAt: z.date().nullable(),
  href: z.string(),
});
export type SystemSituationMaintenance = z.infer<
  typeof SystemSituationMaintenanceSchema
>;

/** A downstream system (one that depends on this one). */
export const SystemDownstreamItemSchema = z.object({
  systemId: z.string(),
  name: z.string(),
  status: SystemDisplayStatusSchema,
  since: z.date().nullable(),
  /** Hops from this system (1 = depends on it directly). */
  depth: z.number().int().min(1),
});
export type SystemDownstreamItem = z.infer<typeof SystemDownstreamItemSchema>;

/** A status page component that shows this system. */
export const SystemStatusPageComponentSchema = z.object({
  statusPageId: z.string(),
  statusPageName: z.string(),
  /** The label the page shows for the system (its public name). */
  label: z.string(),
  /** Whether the page is published (publicly reachable). */
  published: z.boolean(),
});
export type SystemStatusPageComponent = z.infer<
  typeof SystemStatusPageComponentSchema
>;

/**
 * One generic row of a contributed {@link SystemSituationSection}: a labeled
 * item with an optional status and link, rendered by the hub without the
 * catalog knowing the contributing domain.
 */
export const SystemSituationSectionItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  detail: z.string().nullable().optional(),
  status: SystemDisplayStatusSchema.nullable().optional(),
  since: z.date().nullable().optional(),
  href: z.string().nullable().optional(),
});
export type SystemSituationSectionItem = z.infer<
  typeof SystemSituationSectionItemSchema
>;

/**
 * A section a domain plugin contributes to the system's situation WITHOUT a
 * catalog change (the open counterpart of the fixed `failing` / `response` /
 * `reach` parts). `id` is the contributor's qualified section id.
 */
export const SystemSituationSectionSchema = z.object({
  /** Qualified section id, `<pluginId>.<section>`. */
  id: z.string(),
  /** Contributing source id (appears in `coverage`). */
  sourceId: z.string(),
  title: z.string(),
  items: z.array(SystemSituationSectionItemSchema),
  /** Items the caller may not read: counted, never named. */
  hiddenCount: z.number().int().min(0).optional(),
});
export type SystemSituationSection = z.infer<
  typeof SystemSituationSectionSchema
>;

/**
 * Which sources answered. `checkedSources` were read; `inaccessibleSources`
 * were skipped because the caller may not read them (NOT "nothing found");
 * `failedSources` errored or timed out. Never claim an all-clear from a
 * source that is not in `checkedSources`.
 */
export const SystemHubCoverageSchema = z.object({
  checkedSources: z.array(z.string()),
  inaccessibleSources: z.array(z.string()),
  failedSources: z.array(z.string()),
  /**
   * Plain words for every source id listed above ("health checks"), so a
   * client can name a source without knowing which plugins exist.
   */
  sourceLabels: z.record(z.string(), z.string()),
});
export type SystemHubCoverage = z.infer<typeof SystemHubCoverageSchema>;

export const SystemSituationSchema = z.object({
  systemId: z.string(),
  evaluatedAt: z.date(),
  /** Rolled-up status (worst wins, `worstStatus` rank). */
  status: SystemDisplayStatusSchema,
  /** When the system entered `status` (worst environment); null = unknown. */
  since: z.date().nullable(),
  /** Environment `since` refers to; null = env-less / rollup. */
  sinceEnvironmentId: z.string().nullable(),
  /** Per-environment status, for the meta line ("production down"). */
  environments: z.array(
    z.object({
      environmentId: z.string(),
      name: z.string(),
      status: SystemDisplayStatusSchema,
    }),
  ),
  /** Failing items, worst first, then longest failing first. */
  failing: z.array(SystemFailingItemSchema),
  response: z.object({
    incidents: z.array(SystemSituationIncidentSchema),
    maintenances: z.array(SystemSituationMaintenanceSchema),
  }),
  reach: z.object({
    /** Downstream systems the caller may read. */
    downstream: z.array(SystemDownstreamItemSchema),
    /** Downstream systems the caller may NOT read: counted, never named. */
    hiddenDownstreamCount: z.number().int().min(0),
    statusPageComponents: z.array(SystemStatusPageComponentSchema),
    /**
     * The failed sources (also in `coverage.failedSources`) that feed this
     * part: while there is one, the lists above may be incomplete.
     */
    failedSources: z.array(z.string()),
  }),
  /** Open sections contributed by domain plugins, in source order. */
  sections: z.array(SystemSituationSectionSchema).default([]),
  coverage: SystemHubCoverageSchema,
});
export type SystemSituation = z.infer<typeof SystemSituationSchema>;

/** Kind of a recent-changes entry. */
export const SystemActivityKindSchema = z.enum([
  "status",
  "incident",
  "maintenance",
  "automation-run",
  "gitops-sync",
  "config-change",
  "catalog-change",
  "dependency",
]);

/** One entry of the system's recent changes, newest first. */
export const SystemActivityItemSchema = z.object({
  /** `${sourceId}:${nativeId}`, unique across sources. */
  id: z.string(),
  sourceId: z.string(),
  kind: SystemActivityKindSchema,
  at: z.date(),
  /** One line, e.g. "Check edited · timeout 5s -> 2s". */
  title: z.string(),
  /** Optional status the entry stands for (a status change, a failed run). */
  status: SystemDisplayStatusSchema.nullable(),
  /** Who did it (user name, "GitOps", an automation name); null = system. */
  actor: z.string().nullable(),
  href: z.string().nullable(),
});
export type SystemActivityItem = z.infer<typeof SystemActivityItemSchema>;

export const GetSystemSituationInputSchema = z.object({
  systemId: ResourceIdSchema,
  /** Scope status and failing items to one environment; omit for all. */
  environmentId: ResourceIdSchema.nullable().optional(),
});

export const GetSystemActivityInputSchema = z.object({
  systemId: ResourceIdSchema,
  limit: z.number().int().min(1).max(100).default(20),
  /** Page backwards: only entries strictly older than this. */
  before: z.coerce.date().optional(),
});

export const SystemActivityPageSchema = z.object({
  items: z.array(SystemActivityItemSchema),
  coverage: SystemHubCoverageSchema,
});
export type SystemActivityPage = z.infer<typeof SystemActivityPageSchema>;
