import { resolveRoute } from "@checkstack/common";
import type { ProblemNotifyContext, ProblemReportInput } from "@checkstack/problems-backend-api";
import { severityImportance } from "@checkstack/problems-common";
import {
  createSatelliteSubject,
  satelliteAlertType,
  satelliteCollapseKey,
  satelliteRoutes,
  satelliteTarget,
  type satelliteOfflineProblem,
} from "@checkstack/satellite-common";
import type { ProblemEvidenceOf, ProblemKeyOf } from "@checkstack/problems-common";

type Key = ProblemKeyOf<typeof satelliteOfflineProblem>;
type Evidence = ProblemEvidenceOf<typeof satelliteOfflineProblem>;

/**
 * The report for one satellite connection edge. `bad` on the heartbeat-lost
 * edge (the checks it runs silently stop), `clear` when it connects again.
 * A clean disconnect (a restart) is not a problem: the heartbeat monitor opens
 * one only if it does not come back before the offline threshold.
 */
export function satelliteProblemReport({
  satelliteId,
  name,
  region,
  lastHeartbeatAt,
  condition,
  observedAt,
}: {
  satelliteId: string;
  name: string;
  region: string;
  lastHeartbeatAt: Date | null;
  condition: "bad" | "clear";
  observedAt: Date;
}): ProblemReportInput<Key, Evidence> {
  return {
    key: { satelliteId },
    condition,
    severity: "error",
    title: `Satellite offline: ${name}`,
    summary:
      `Satellite **${name} (${region})** stopped sending heartbeats. ` +
      "Health checks assigned to it are not running, so the systems it probes " +
      "keep showing their last known status until it reconnects.",
    evidence: {
      satelliteName: name,
      region,
      lastHeartbeatAt: lastHeartbeatAt ? lastHeartbeatAt.toISOString() : null,
    },
    observedAt,
  };
}

/**
 * The `notifyFollowers` input for one problem message: the connectivity alert
 * type about this satellite (reaches its followers), plus the satellite
 * readers as default followers, so admins hear about it without a follow.
 */
export function buildSatelliteProblemDispatch({
  context,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
}) {
  const { message, problem, idempotencyKey, flapSummary, defaultFollowerUserIds } = context;
  const { satelliteName, region } = problem.evidenceLatest;
  const where = `${satelliteName} (${region})`;
  const recovered = message === "recovered";
  const title =
    message === "recovered"
      ? `Satellite online: ${satelliteName}`
      : message === "flapping"
        ? `Satellite flapping: ${satelliteName}`
        : message === "still-open"
          ? `Still offline: ${satelliteName}`
          : problem.title;
  const body = recovered
    ? `Satellite **${where}** reconnected and is executing checks again.` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : message === "flapping"
      ? `Satellite **${where}** went offline again shortly after reconnecting. ` +
        "You will hear once it stayed connected."
      : (problem.summary ?? `Satellite **${where}** is offline.`);
  return {
    alertTypeId: satelliteAlertType.alertTypeId,
    about: [satelliteAlertType.about(satelliteTarget, problem.key.satelliteId)],
    subjects: [
      createSatelliteSubject({
        id: problem.key.satelliteId,
        name: satelliteName,
        url: resolveRoute(satelliteRoutes.routes.list),
      }),
    ],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: satelliteCollapseKey(problem.key.satelliteId),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
    ...(defaultFollowerUserIds.length > 0 ? { defaultFollowerUserIds } : {}),
  };
}
