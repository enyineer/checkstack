import { formatDistanceToNow } from "date-fns";
import type { StatusOrNeutral } from "@checkstack/common";
import type { PushEndpoint, PushEndpointState } from "@checkstack/healthcheck-push-common";

/** How a state reads to a person, and the status glyph it takes. */
export function describeEndpointState({
  state,
}: {
  state: PushEndpointState;
}): { label: string; status: StatusOrNeutral } {
  switch (state) {
    case "no-endpoint": {
      return { label: "No URL yet", status: "neutral" };
    }
    case "waiting": {
      return { label: "Waiting for the first call", status: "nodata" };
    }
    case "ok": {
      return { label: "Last call succeeded", status: "up" };
    }
    case "failed": {
      return { label: "Last call reported a failure", status: "down" };
    }
    case "running": {
      return { label: "Job is running", status: "neutral" };
    }
    case "late": {
      return { label: "Call overdue", status: "down" };
    }
  }
}

/** "Last call 3 minutes ago" / "No call received yet". */
export function describeLastPing({
  endpoint,
}: {
  endpoint: Pick<PushEndpoint, "lastPingAt">;
}): string {
  if (!endpoint.lastPingAt) return "No call received yet";
  return `Last call ${formatDistanceToNow(new Date(endpoint.lastPingAt), { addSuffix: true, includeSeconds: true })}`;
}

/** When the next call is due at the latest, in words. */
export function describeNextDeadline({
  endpoint,
  now,
}: {
  endpoint: Pick<PushEndpoint, "nextDeadline" | "state">;
  now: Date;
}): string | undefined {
  if (!endpoint.nextDeadline) return undefined;
  const deadline = new Date(endpoint.nextDeadline);
  const relative = formatDistanceToNow(deadline, { addSuffix: true });
  return deadline.getTime() < now.getTime()
    ? `Was due ${relative}`
    : `Next call due ${relative}`;
}

/** The label of one slice: its environment, or "All of the system" without one. */
export function sliceLabel({
  endpoint,
}: {
  endpoint: Pick<PushEndpoint, "environmentName">;
}): string {
  return endpoint.environmentName ?? "This system";
}
