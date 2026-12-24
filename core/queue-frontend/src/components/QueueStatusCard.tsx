import { countLabel } from "@checkstack/common";
import type { LagSeverity, QueueStatsDto } from "@checkstack/queue-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Disclosure,
  QueryErrorState,
  StatTile,
  StatusBadge,
  formatNumber,
  formatRelativeTime,
} from "@checkstack/ui";
import { AlertTriangle } from "lucide-react";
import { queueState, type QueueNotice } from "./queueWording.logic";

/**
 * Jobs that were due while Checkstack was not running and were too old to be
 * useful. Nothing to do, but it answers "why did nobody get a message?", so it
 * is a quiet line that opens, not a second box.
 */
const SkippedJobs = ({ skipped }: { skipped: QueueStatsDto["skipped"] }) => {
  const total = skipped.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <Disclosure label={`${countLabel({ count: total, singular: "old job" })} left out last week`}>
      <div className="mt-2 space-y-2 text-sm text-muted-foreground">
        <p>
          They waited too long, usually because Checkstack was not running. Messages and on-call
          alerts about the past are left out. Cleanups always run.
        </p>
        <ul className="list-disc space-y-0.5 pl-4">
          {skipped.map((entry) => (
            <li key={`${entry.queue}/${entry.consumerGroup}`}>
              {entry.label}: {formatNumber(entry.count)} (the oldest from{" "}
              <span title={entry.oldestDueAt.toString()}>
                {formatRelativeTime(entry.oldestDueAt)}
              </span>
              )
            </li>
          ))}
        </ul>
      </div>
    </Disclosure>
  );
};

/**
 * The top of the queue section: one state, where the jobs wait and the counts,
 * then at most one box with something to act on.
 */
export const QueueStatusCard = ({
  backendName,
  stats,
  severity,
  notice,
  error,
  onRetry,
}: {
  /** The readable name of the active queue; `undefined` while it loads. */
  backendName: string | undefined;
  stats: QueueStatsDto | undefined;
  severity: LagSeverity;
  notice: QueueNotice | undefined;
  error?: unknown;
  onRetry: () => void;
}) => {
  const broken = notice?.tone === "danger";
  const state = stats && queueState({ pending: stats.pending, severity });
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Queue</CardTitle>
          <CardDescription>
            Checks, alerts and automations wait here for their turn.
            {backendName !== undefined && ` You use: ${backendName}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {broken ? (
            <StatusBadge status="down" label="Not working" />
          ) : error === undefined ? (
            <>
              <StatusBadge status={state?.status ?? "neutral"} label={state?.text ?? "Loading…"} />
              {stats && (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <StatTile
                    label="Waiting"
                    value={formatNumber(stats.pending)}
                    note={`${formatNumber(stats.delayed)} more start later`}
                  />
                  <StatTile
                    label="Running"
                    value={formatNumber(stats.processing)}
                    note="right now"
                  />
                  <StatTile
                    label="Finished"
                    value={formatNumber(stats.completed)}
                    note="recently"
                  />
                  <StatTile
                    label="Failed"
                    value={formatNumber(stats.failed)}
                    note="recently"
                    tone={stats.failed > 0 ? "danger" : "neutral"}
                  />
                </div>
              )}
              {stats && stats.skipped.length > 0 && <SkippedJobs skipped={stats.skipped} />}
            </>
          ) : (
            <QueryErrorState error={error} onRetry={onRetry} resource="queue status" />
          )}
        </CardContent>
      </Card>
      {notice && (
        <Alert tone={notice.tone}>
          <AlertIcon>
            <AlertTriangle className="h-5 w-5" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>{notice.title}</AlertTitle>
            <AlertDescription>{notice.description}</AlertDescription>
            {notice.details !== undefined && (
              <Disclosure label="Show details" className="mt-2">
                <p className="mt-1 break-words text-xs text-muted-foreground">{notice.details}</p>
              </Disclosure>
            )}
          </AlertContent>
        </Alert>
      )}
    </div>
  );
};
