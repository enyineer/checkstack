import { worstStatus, type StatusKind } from "@checkstack/common";

/**
 * The status the favicon shows, from every source's report. Per the Porcelain
 * plan (M15) "no data" never drives the favicon: a fleet with unmonitored
 * systems is not an alert. Likewise `paused` (a choice) and `up` show the
 * plain mark. So only down / degraded / maintenance survive; anything else
 * yields `undefined` (the plain mark).
 */
export function faviconStatus({
  reports,
}: {
  reports: Iterable<StatusKind | undefined>;
}): StatusKind | undefined {
  const alerting: StatusKind[] = [];
  for (const status of reports) {
    if (status === "down" || status === "degraded" || status === "maintenance") {
      alerting.push(status);
    }
  }
  return worstStatus({ statuses: alerting });
}

/** Title prefix for the tab: "Systems down · ", "Systems degraded · " or none. */
export function faviconTitlePrefix({
  status,
}: {
  status: StatusKind | undefined;
}): string | undefined {
  if (status === "down") return "Systems down · ";
  if (status === "degraded") return "Systems degraded · ";
  return undefined;
}
