import { formatDuration, resolveRoute, toStoredText } from "@checkstack/common";
import type { ProblemNotifyContext, ProblemReportInput } from "@checkstack/problems-backend-api";
import { severityImportance, type ProblemStoryInput, problemMessageStage } from "@checkstack/problems-common";
import {
  createSatelliteSubject,
  satelliteAlertType,
  satelliteCollapseKey,
  satelliteProblemMessages,
  satelliteRoutes,
  satelliteTarget,
  type satelliteOfflineProblem,
} from "@checkstack/satellite-common";
import type { ProblemEvidenceOf, ProblemKeyOf } from "@checkstack/problems-common";

type Key = ProblemKeyOf<typeof satelliteOfflineProblem>;
type Evidence = ProblemEvidenceOf<typeof satelliteOfflineProblem>;

/** Stable ids of the "Satellite offline" story. */
export const SATELLITE_STORY_IDS = { group: "heartbeats", item: "heartbeat" } as const;

/**
 * The plain-language story of one satellite going quiet: headline with the
 * satellite's name and how long it has been silent, one finding (its
 * heartbeat) with human facts, and links to the satellite.
 */
export function buildSatelliteStory({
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
}): ProblemStoryInput {
  const m = satelliteProblemMessages;
  const silentMs = lastHeartbeatAt ? Math.max(0, observedAt.getTime() - lastHeartbeatAt.getTime()) : null;
  const silence = silentMs === null ? null : formatDuration({ ms: silentMs, smallest: "min", maxParts: 2 });
  const failing = condition === "bad";
  let headline = toStoredText({ ref: m.backOnlineHeadline, params: { name } });
  if (failing) {
    headline =
      silence === null
        ? toStoredText({ ref: m.offlineHeadlineNever, params: { name } })
        : toStoredText({ ref: m.offlineHeadline, params: { name, silence } });
  }
  const link = (role: "subject" | "primary", ref: typeof m.linkSatellite) => ({
    namespace: "satellite",
    kindId: "satellite",
    label: toStoredText({ ref, params: { name } }),
    resourceType: "satellite.satellite",
    resourceId: satelliteId,
    role,
  });
  return {
    headline,
    findings: [
      {
        id: SATELLITE_STORY_IDS.group,
        symptom: toStoredText({ ref: failing ? m.symptom : m.symptomBack }),
        items: [
          {
            id: SATELLITE_STORY_IDS.item,
            label: toStoredText({ ref: m.itemName, params: { name } }),
            context: toStoredText({ ref: failing ? m.context : m.contextBack }),
            state: failing ? "failing" : "ok",
            facts: [
              {
                field: toStoredText({ ref: m.factLastHeartbeat }),
                value: lastHeartbeatAt
                  ? { type: "time", at: lastHeartbeatAt.toISOString() }
                  : m.never.default,
              },
              // No `worseWhen`: silence always grows while the satellite is away.
              ...(silentMs === null || !failing
                ? []
                : [
                    {
                      field: toStoredText({ ref: m.factSilentFor }),
                      value: { type: "duration" as const, ms: silentMs },
                    },
                  ]),
              { field: toStoredText({ ref: m.factRegion }), value: region },
            ],
          },
        ],
      },
    ],
    links: [link("subject", m.linkSatellite), link("primary", m.linkOpen)],
  };
}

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
      `Satellite **${name}** stopped reporting. The checks assigned to it do not run ` +
      "until it is back, so their systems keep their last known status.",
    evidence: {
      satelliteName: name,
      region,
      lastHeartbeatAt: lastHeartbeatAt ? lastHeartbeatAt.toISOString() : null,
    },
    story: buildSatelliteStory({ satelliteId, name, region, lastHeartbeatAt, condition, observedAt }),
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
  const { satelliteName } = problem.evidenceLatest;
  const recovered = message === "recovered";
  const title =
    message === "recovered"
      ? `Satellite ${satelliteName} is back online`
      : message === "flapping"
        ? `Satellite ${satelliteName} keeps going offline`
        : message === "still-open"
          ? `Satellite ${satelliteName} is still offline`
          : problem.title;
  const body = recovered
    ? `Satellite **${satelliteName}** is back online. The checks assigned to it run again.` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : message === "flapping"
      ? `Satellite **${satelliteName}** went offline again shortly after it came back. ` +
        "You get one more message when it stays online."
      : (problem.summary ?? `Satellite **${satelliteName}** is offline.`);
  return {
    alertTypeId: satelliteAlertType.id,
    stage: problemMessageStage({ message }),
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
