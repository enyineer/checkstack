import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";
import {
  automaticRecoveryMs,
  defineProblemKind,
  type ProblemSeverity,
} from "@checkstack/problems-common";
import { healthCheckAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * One problem thread per check x system x environment. `environmentId` is
 * `null` for an env-less run (a system without environments, or an assignment
 * that opted out): that is its OWN problem, never the system rollup.
 */
export const HealthCheckProblemKeySchema = z.object({
  configurationId: z.string(),
  systemId: z.string(),
  environmentId: z.string().nullable(),
});
export type HealthCheckProblemKey = z.infer<typeof HealthCheckProblemKeySchema>;

/** Longest one-line failure text kept in the evidence. */
export const HEALTH_PROBLEM_TEXT_MAX = 200;

const OneLine = z.string().max(HEALTH_PROBLEM_TEXT_MAX);

/** What one collector of the run reported (one-line summaries only). */
export const HealthCheckProblemCollectorSchema = z.object({
  /** The collector entry id within the check. */
  id: z.string(),
  /** The collector type, `<plugin>.<collector>`. */
  collectorId: z.string(),
  ok: z.boolean(),
  /** Transport error of the collector, if it could not complete. */
  error: OneLine.nullable(),
  /** Failed assertions, one line each ("statusCode equals 200, got 503"). */
  failedAssertions: z.array(OneLine).max(20),
});
export type HealthCheckProblemCollector = z.infer<typeof HealthCheckProblemCollectorSchema>;

/**
 * What a run told us, frozen at open, at close and kept as the latest. Holds
 * the same one-line, secret-masked summaries the system page shows to anyone
 * who may read the system's health; the full raw run stays behind the check's
 * run history (manage access).
 */
export const HealthCheckProblemEvidenceSchema = z.object({
  checkName: z.string(),
  systemName: z.string(),
  environmentName: z.string().nullable(),
  /** The check's evaluated status after this run (thresholds applied). */
  status: z.enum(["healthy", "degraded", "unhealthy"]),
  /** The status of the run itself. */
  runStatus: z.enum(["healthy", "degraded", "unhealthy"]),
  /** When the run executed (RFC 3339). */
  runAt: z.string(),
  latencyMs: z.number().nullable(),
  /** "Local" or the satellite that ran it. */
  sourceLabel: z.string().nullable(),
  /** One line: why the run failed, or null. */
  failure: OneLine.nullable(),
  collectors: z.array(HealthCheckProblemCollectorSchema).max(50),
});
export type HealthCheckProblemEvidence = z.infer<typeof HealthCheckProblemEvidenceSchema>;

/**
 * A health check failing on one system (and environment). Readable by anyone
 * who may read the system AND its health status, exactly the audience of the
 * system page's failing-checks list.
 */
export const healthCheckProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "check-failing",
  label: "Health check failing",
  description:
    "A health check is degraded or unhealthy on a system (and environment) after its failure thresholds were reached.",
  icon: "HeartPulse",
  key: new Versioned({ version: 1, schema: HealthCheckProblemKeySchema }),
  evidence: new Versioned({ version: 1, schema: HealthCheckProblemEvidenceSchema }),
  gate: {
    all: [
      {
        by: "resource",
        resourceType: catalogResourceTypes.system,
        rule: catalogAccess.system.read,
      },
      {
        by: "resource",
        resourceType: catalogResourceTypes.system,
        rule: healthCheckAccess.status,
      },
    ],
  },
  gateId: (key) => key.systemId,
  systemId: (key) => key.systemId,
  environmentId: (key) => key.environmentId,
  // The per-assignment recovery time is passed on every report; this default
  // only applies to a report that carries none (a 60 s check's Automatic).
  recovery: { defaultMs: automaticRecoveryMs({ intervalMs: 60_000 }) },
  // De-escalations (unhealthy -> degraded) reach the kind; each assignment's
  // notification policy decides whether they are sent.
  notifyOnDeescalate: true,
});

/** Problem severity of an evaluated check status. */
export function healthProblemSeverity({
  status,
}: {
  status: "degraded" | "unhealthy";
}): ProblemSeverity {
  return status === "unhealthy" ? "critical" : "warning";
}

/**
 * The recovery time of one assignment, in ms: its custom `recoverySeconds`, or
 * Automatic (about two runs of the check, between 2 and 30 minutes).
 */
export function healthCheckRecoveryMs({
  recoverySeconds,
  intervalSeconds,
}: {
  recoverySeconds: number | null;
  intervalSeconds: number;
}): number {
  if (recoverySeconds !== null) return recoverySeconds * 1000;
  return automaticRecoveryMs({ intervalMs: intervalSeconds * 1000 });
}

/** The link namespace of a health-check problem story (resolved by the health-check frontend). */
export const HEALTH_STORY_LINK_NAMESPACE = "healthcheck";

/** Link kinds within {@link HEALTH_STORY_LINK_NAMESPACE}. */
export const HEALTH_STORY_LINK_KINDS = { check: "check", run: "run" } as const;

/** The resource type of a run link. */
export const HEALTH_RUN_LINK_RESOURCE_TYPE = "healthcheck.run";

/** A run link's resource id: `<configurationId>/<systemId>/<runId>`. */
export function healthRunLinkId({
  configurationId,
  systemId,
  runId,
}: {
  configurationId: string;
  systemId: string;
  runId: string;
}): string {
  return `${configurationId}/${systemId}/${runId}`;
}

/** Split a {@link healthRunLinkId}; `undefined` when it is not one. */
export function parseHealthRunLinkId({
  resourceId,
}: {
  resourceId: string;
}): { configId: string; systemId: string; runId: string } | undefined {
  const [configId, systemId, runId, ...rest] = resourceId.split("/");
  if (!configId || !systemId || !runId || rest.length > 0) return undefined;
  return { configId, systemId, runId };
}
