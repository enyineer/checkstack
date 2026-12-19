import { formatDuration } from "@checkstack/common";
import { Link, useParams } from "react-router";
import {
  ExtensionComponent,
  ExtensionSlot,
  usePluginClient,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import {
  ProblemActionsSlot,
  ProblemEvidenceSlot,
  ProblemsApi,
  type ProblemDetail,
  type ProblemEvidenceMoment,
} from "@checkstack/problems-common";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  PageLayout,
  StatusPill,
  Table,
  TableBody,
  TableCell,
  TableRow,
  formatDateTime,
  formatRelativeTime,
  useNow,
} from "@checkstack/ui";
import { ResponderControl } from "../components/ResponderControl";
import {
  flattenEvidence,
  problemDurationMs,
  problemEventLabel,
  problemFlappingLine,
  problemLifecycleLine,
  problemOpenedWording,
  problemRecoveryLine,
  problemSeverityLabel,
  problemStateLabel,
  problemStateStatus,
} from "../logic/problem-display.logic";

/** Durations on this page use the shared compact style ("2h 5m"). */
const compactDuration = (ms: number): string =>
  formatDuration({ ms, style: "compact" });

/**
 * The problem permalink (`/problems/:problemId`): every notification about a
 * problem links here. It keeps what was known when the problem started (and
 * ended) after the live data is gone.
 */
export function ProblemPage() {
  const { problemId = "" } = useParams<{ problemId: string }>();
  const client = usePluginClient(ProblemsApi);
  const read = client.getProblem.useGatedQuery(
    { id: problemId },
    { enabled: problemId.length > 0, retry: false },
  );

  if (read.state !== "ready") {
    return (
      <PageLayout title="Problem" loading={read.state === "loading"}>
        {(read.state === "error" || read.state === "idle") && (
          <EmptyState
            title="Problem not found"
            description="It may have been deleted (closed problems are kept for a limited time), or you cannot see it."
          />
        )}
      </PageLayout>
    );
  }
  const problem = read.data;

  return (
    <PageLayout
      title={problem.title}
      meta={<ProblemMeta problem={problem} />}
      actions={
        <div className="flex items-center gap-2">
          <ExtensionSlot slot={ProblemActionsSlot} context={{ problem }} />
        </div>
      }
    >
      <div className="grid gap-4">
        <LifecycleCard problem={problem} />
        <EvidenceCard problem={problem} />
        <TimelineCard problem={problem} />
        {problem.links.length > 0 && <LinksCard problem={problem} />}
        {problem.previousOccurrences.length > 0 && <PreviousCard problem={problem} />}
      </div>
    </PageLayout>
  );
}

function ProblemMeta({ problem }: { problem: ProblemDetail }) {
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <StatusPill status={problemStateStatus({ state: problem.state })} size="sm">
        {problemStateLabel({ state: problem.state })}
      </StatusPill>
      <span>{problem.kindLabel}</span>
      <span>· {problemSeverityLabel({ severity: problem.severity })}</span>
      <span>
        · {problemOpenedWording({ problem }).verb} {formatRelativeTime(problem.openedAt)}
      </span>
      {problem.occurrence > 1 && <span>· occurrence {problem.occurrence}</span>}
    </span>
  );
}

function LifecycleCard({ problem }: { problem: ProblemDetail }) {
  const now = useNow({ intervalMs: 30_000 });
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle>Status</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>{problemLifecycleLine({ problem, formatTime: (value) => formatDateTime(value) })}</p>
        {problem.summary && <p className="text-muted-foreground">{problem.summary}</p>}
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-muted-foreground">
          <dt>{problemOpenedWording({ problem }).durationLabel}</dt>
          <dd>{compactDuration(problemDurationMs({ problem, now }))}</dd>
          <dt>Responder</dt>
          <dd>
            <ResponderControl problem={problem} />
          </dd>
          <dt>Recovery time</dt>
          <dd>
            {problemRecoveryLine({
              recoveryMs: problem.recoveryMs,
              formatDuration: compactDuration,
            })}
          </dd>
          {problem.flapCount > 0 && (
            <>
              <dt>Flapping</dt>
              <dd>
                {problemFlappingLine({
                  problem,
                  stableMs: problem.stableMs,
                  formatTime: (value) => formatDateTime(value),
                  formatDuration: compactDuration,
                })}
              </dd>
            </>
          )}
          {problem.mutedBy && (
            <>
              <dt>Notifications</dt>
              <dd>Muted when it opened (for example by a maintenance window).</dd>
            </>
          )}
        </dl>
      </CardContent>
    </Card>
  );
}

/** Then vs now: evidence frozen at open next to the latest (or the close). */
function EvidenceCard({ problem }: { problem: ProblemDetail }) {
  const closed = problem.state === "closed";
  const later = closed ? problem.evidenceAtClose : problem.evidenceLatest;
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle>What happened</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <EvidencePanel
          title={problemOpenedWording({ problem }).evidenceAtOpenTitle}
          kindId={problem.kindId}
          evidence={problem.evidenceAtOpen}
          moment="open"
        />
        <EvidencePanel
          title={closed ? "When it closed" : "Now"}
          kindId={problem.kindId}
          evidence={later}
          moment={closed ? "close" : "latest"}
        />
      </CardContent>
    </Card>
  );
}

function EvidencePanel({
  title,
  kindId,
  evidence,
  moment,
}: {
  title: string;
  kindId: string;
  evidence: Record<string, unknown> | null;
  moment: ProblemEvidenceMoment;
}) {
  const renderers = useSlotExtensions(ProblemEvidenceSlot).filter(
    (extension) => extension.metadata.kindId === kindId,
  );
  const rows = flattenEvidence({ evidence });
  return (
    <section className="rounded border border-border bg-surface p-3">
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">{title}</h3>
      {evidence === null ? (
        <p className="text-sm text-muted-foreground">Nothing recorded.</p>
      ) : renderers.length > 0 ? (
        renderers.map((extension) => (
          <ExtensionComponent
            key={extension.id}
            extension={extension}
            context={{ kindId, evidence, moment }}
          />
        ))
      ) : (
        <Table>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell className="text-muted-foreground">{row.key}</TableCell>
                <TableCell>{row.value}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

function TimelineCard({ problem }: { problem: ProblemDetail }) {
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle>Timeline</CardTitle>
      </CardHeader>
      <CardContent>
        {problem.eventsTruncated && (
          <p className="mb-2 text-xs text-muted-foreground">Showing the latest events.</p>
        )}
        <ol className="space-y-2 text-sm" data-testid="problem-timeline">
          {problem.events.map((event) => (
            <li key={event.seq} className="flex gap-3">
              <time className="w-40 shrink-0 text-muted-foreground" dateTime={event.at.toISOString()}>
                {formatDateTime(event.at)}
              </time>
              <span>
                {problemEventLabel({ type: event.type, backfilled: problem.backfilled })}
                {event.note ? <span className="text-muted-foreground">: {event.note}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function LinksCard({ problem }: { problem: ProblemDetail }) {
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle>Linked</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-1 text-sm">
          {problem.links.map((link) => (
            <li key={`${link.linkTypeId}:${link.objectId}`}>
              <span className="text-muted-foreground">{link.linkTypeLabel}: </span>
              {link.href ? (
                <Link className="text-link hover:underline" to={link.href}>
                  {link.label ?? "Unknown item"}
                </Link>
              ) : (
                (link.label ?? "Unknown item")
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function PreviousCard({ problem }: { problem: ProblemDetail }) {
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle>Earlier occurrences</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-1 text-sm">
          {problem.previousOccurrences.map((previous) => (
            <li key={previous.id}>
              <Link className="text-link hover:underline" to={previous.href}>
                {formatDateTime(previous.openedAt)}
              </Link>
              {previous.backfilled === true && (
                <span className="text-muted-foreground"> (first seen)</span>
              )}
              <span className="text-muted-foreground">
                {" "}
                · {problemStateLabel({ state: previous.state })}
                {previous.closedAt
                  ? ` after ${compactDuration(problemDurationMs({ problem: previous, now: previous.closedAt }))}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
