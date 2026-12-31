import { resolveRoute, formatDuration } from "@checkstack/common";
import { Link, useParams } from "react-router";
import { useMemo } from "react";
import {
  problemsRoutes,
  ProblemNoticeSlot,
  diffStories,
  storyHasFindings,
  type ProblemDetail,
} from "@checkstack/problems-common";
import {
  NotFound,
  QueryErrorState,
  Disclosure,
  PageLayout,
  formatDateTime,
  formatRelativeTime,
  useNow,
  FactList,
  MetaLine,
  Panel,
  Subheading,
  standaloneLinkClass,
  cn,
  touchTargetTiny,
} from "@checkstack/ui";
import { ExtensionSlot, isObjectMissing, readyData, useBreadcrumbLabel, usePluginClient } from "@checkstack/frontend-api";
import { ProblemsApi } from "@checkstack/problems-common";
import { ResponderControl } from "../components/ResponderControl";
import { ActionBar } from "../components/story/ActionBar";
import { FindingsSection } from "../components/story/FindingsSection";
import { HeadlineCard } from "../components/story/HeadlineCard";
import { EvidencePanel, TechnicalDetails } from "../components/story/TechnicalDetails";
import { WhereToLook } from "../components/story/WhereToLook";
import { useStoryLinks } from "../hooks/useStoryLinks";
import {
  problemDurationMs,
  problemEventText,
  problemFlappingLine,
  problemLifecycleLine,
  problemOpenedWording,
  problemRecoveryLine,
  problemMetaFacts,
  problemStateLabel,
  problemStateStatus,
} from "../logic/problem-display.logic";
import { partitionLinks } from "../logic/problem-story.logic";

/** Durations on this page are compact, in whole seconds ("33 s", "2 h 5 min"). */
const compactDuration = (ms: number): string =>
  formatDuration({ ms, style: "compact", smallest: "s" });

/** How many timeline events the page shows before folding the rest. */
const TIMELINE_VISIBLE = 5;

/**
 * The problem permalink (`/problems/:problemId`): every notification about a
 * problem links here. It tells what is wrong in plain language first (the
 * kind's story), what to do next, and keeps the technical detail one fold
 * away. It also keeps what was known when the problem started (and ended)
 * after the live data is gone.
 */
export function ProblemPage() {
  const { problemId = "" } = useParams<{ problemId: string }>();
  const client = usePluginClient(ProblemsApi);
  const read = client.getProblem.useGatedQuery(
    { id: problemId },
    { enabled: problemId.length > 0, retry: false },
  );
  useBreadcrumbLabel({
    routeId: problemsRoutes.routes.detail.id,
    label: readyData(read)?.title,
  });

  if (read.state === "idle" || isObjectMissing(read)) {
    return (
      <NotFound
        subject="problem"
        backTo={{ label: "problems", to: resolveRoute(problemsRoutes.routes.list) }}
      />
    );
  }
  if (read.state !== "ready") {
    return (
      <PageLayout
        title="Problem"
        loading={read.state === "loading"}
        loadingKind="detail"
      >
        {read.state === "error" && (
          <QueryErrorState
            error={read.error}
            resource="this problem"
            onRetry={() => void read.refetch()}
          />
        )}
      </PageLayout>
    );
  }
  return <ProblemView problem={read.data} />;
}

function ProblemView({ problem }: { problem: ProblemDetail }) {
  const closed = problem.state === "closed";
  const storyLinks = useStoryLinks({ problemId: problem.id, story: problem.story });
  const resolved =
    storyLinks.state === "ready" ? storyLinks.data : { links: [], incomplete: false };
  const { subjects, primary, related } = partitionLinks({ links: resolved.links });
  const hasFindings = storyHasFindings({ story: problem.story });
  const diff = useMemo(
    () =>
      hasFindings
        ? diffStories({
            // The story at open is the baseline; a problem opened before stories existed has none.
            atOpen: problem.storyAtOpen,
            later: problem.story,
          })
        : null,
    [hasFindings, problem.story, problem.storyAtOpen],
  );
  const openTitle = problemOpenedWording({ problem }).evidenceAtOpenTitle;
  const recoveryLine = problemRecoveryLine({
    recoveryMs: problem.recoveryMs,
    formatDuration: compactDuration,
  });
  const relatedExpected = problem.story.links.filter((link) => link.role === "related").length;

  return (
    <PageLayout
      title={problem.title}
      status={{
        kind: problemStateStatus({ state: problem.state, severity: problem.severity }),
        label: problemStateLabel({ state: problem.state }),
      }}
      meta={<ProblemMeta problem={problem} />}
    >
      {subjects.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label="Affected" data-testid="problem-subjects">
          {subjects.map(({ link, name, href }) => (
            <li key={`${link.namespace}:${link.resourceId}`}>
              <Link
                to={href}
                className={cn("inline-flex max-w-full items-center rounded border border-border bg-card px-2 py-0.5 text-xs text-foreground [overflow-wrap:anywhere] hover:bg-hover", touchTargetTiny)}
              >
                {name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_auto_auto_1fr]">
        <div className="min-w-0 space-y-2 lg:col-start-1 lg:row-start-1">
          <HeadlineCard problem={problem} diff={diff} />
          <ExtensionSlot slot={ProblemNoticeSlot} context={{ problem }} />
        </div>
        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <ActionBar problem={problem} primary={primary} />
        </div>
        <div className="min-w-0 lg:col-start-1 lg:row-start-3">
          {diff ? (
            <FindingsSection diff={diff} closed={closed} />
          ) : (
            <EvidenceFindings problem={problem} openTitle={openTitle} />
          )}
        </div>
        <aside
          aria-label="Details"
          data-nav-ok="the page's own side column, not navigation"
          className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-4 lg:row-start-1"
        >
          <WhereToLook
            state={storyLinks.state === "ready" ? "ready" : storyLinks.state === "loading" ? "loading" : storyLinks.state === "error" ? "error" : "idle"}
            links={related}
            incomplete={resolved.incomplete}
            error={storyLinks.state === "error" ? storyLinks.error : undefined}
            onRetry={() => void storyLinks.refetch()}
            expected={relatedExpected}
          />
          <LifecycleCard problem={problem} />
          <LinksCard problem={problem} />
          <TimelineCard problem={problem} />
          {problem.previousOccurrences.length > 0 && <PreviousCard problem={problem} />}
        </aside>
        <div className="min-w-0 self-start lg:col-start-1 lg:row-start-4">
          <TechnicalDetails
            problem={problem}
            recoveryLine={recoveryLine}
            openTitle={openTitle}
            withRenderers={hasFindings}
          />
        </div>
      </div>
    </PageLayout>
  );
}

/**
 * Kinds that ship no story with findings (old rows, kinds not migrated yet):
 * the kind's own evidence renderer fills the Findings position, as the page
 * always did, with a labeled table when there is none.
 */
function EvidenceFindings({
  problem,
  openTitle,
}: {
  problem: ProblemDetail;
  openTitle: string;
}) {
  const closed = problem.state === "closed";
  const later = closed ? problem.evidenceAtClose : problem.evidenceLatest;
  return (
    <section aria-labelledby="problem-evidence-title" data-testid="problem-findings">
      <h2 id="problem-evidence-title" className="mb-2 text-sm font-semibold text-foreground">
        What happened
      </h2>
      <div className="grid gap-3 md:grid-cols-2">
        <EvidencePanel title={openTitle} kindId={problem.kindId} evidence={problem.evidenceAtOpen} moment="open" />
        <EvidencePanel
          title={closed ? "When it closed" : "Now"}
          kindId={problem.kindId}
          evidence={later}
          moment={closed ? "close" : "latest"}
        />
      </div>
    </section>
  );
}

function ProblemMeta({ problem }: { problem: ProblemDetail }) {
  const now = useNow({ intervalMs: 30_000 });
  return (
    <MetaLine
      facts={problemMetaFacts({
        problem,
        duration: compactDuration(problemDurationMs({ problem, now })),
        openedAgo: formatRelativeTime(problem.openedAt),
      })}
    />
  );
}

function SideCard({
  title,
  children,
  testId,
}: {
  title: string;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <Panel as="section" data-testid={testId}>
      <Subheading headingLevel={2} className="mb-2">{title}</Subheading>
      {children}
    </Panel>
  );
}

function LifecycleCard({ problem }: { problem: ProblemDetail }) {
  const now = useNow({ intervalMs: 30_000 });
  return (
    <SideCard title="Status" testId="problem-status">
      <div className="space-y-2 text-sm">
        <p>{problemLifecycleLine({ problem, formatTime: (value) => formatDateTime(value) })}</p>
        <FactList
          facts={[
            {
              label: problemOpenedWording({ problem }).durationLabel,
              value: compactDuration(problemDurationMs({ problem, now })),
            },
            { label: "Responder", value: <ResponderControl problem={problem} /> },
            problem.flapCount > 0 && {
              label: "On and off",
              value: problemFlappingLine({
                problem,
                stableMs: problem.stableMs,
                formatTime: (value) => formatDateTime(value),
                formatDuration: compactDuration,
              }),
            },
            problem.mutedBy && {
              label: "Notifications",
              value: "Muted for now (for example by a maintenance window).",
            },
          ]}
        />
      </div>
    </SideCard>
  );
}

function TimelineCard({ problem }: { problem: ProblemDetail }) {
  const recent = problem.events.slice(-TIMELINE_VISIBLE);
  const earlier = problem.events.slice(0, -TIMELINE_VISIBLE);
  const row = (event: ProblemDetail["events"][number]) => {
    const text = problemEventText({ event, backfilled: problem.backfilled, title: problem.title });
    return (
    // The time goes beside the text only where the CARD has room: from `lg` up
    // the timeline sits in the narrow side column.
    <li key={event.seq} className="flex flex-col gap-0.5 sm:max-lg:flex-row sm:max-lg:gap-3">
      <time className="shrink-0 text-xs text-muted-foreground sm:max-lg:w-36" dateTime={event.at.toISOString()}>
        {formatDateTime(event.at)}
      </time>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {text.label}
        {text.note ? <span className="text-muted-foreground">: {text.note}</span> : null}
      </span>
    </li>
    );
  };
  return (
    <SideCard title="Timeline" testId="problem-timeline-card">
      {problem.eventsTruncated && (
        <p className="mb-2 text-xs text-muted-foreground">Showing the latest events.</p>
      )}
      <ol className="space-y-2 text-sm" data-testid="problem-timeline">
        {recent.map((event) => row(event))}
      </ol>
      {earlier.length > 0 && (
        <Disclosure className="mt-2" label="Earlier events" summary={`${earlier.length}`}>
          <ol className="mt-2 space-y-2 text-sm">{earlier.map((event) => row(event))}</ol>
        </Disclosure>
      )}
    </SideCard>
  );
}

function LinksCard({ problem }: { problem: ProblemDetail }) {
  if (problem.links.length === 0) return null;
  return (
    <SideCard title="Linked">
      <ul className="space-y-1 text-sm">
        {problem.links.map((link) => (
          <li key={`${link.linkTypeId}:${link.objectId}`}>
            <span className="text-muted-foreground">{link.linkTypeLabel}: </span>
            {link.href ? (
              <Link className={standaloneLinkClass} to={link.href}>
                {link.label ?? "Unknown item"}
              </Link>
            ) : (
              (link.label ?? "Unknown item")
            )}
          </li>
        ))}
      </ul>
    </SideCard>
  );
}

function PreviousCard({ problem }: { problem: ProblemDetail }) {
  return (
    <Panel as="section">
      <Disclosure label="Earlier occurrences" summary={`${problem.previousOccurrences.length}`}>
        <ul className="mt-2 space-y-1 text-sm">
          {problem.previousOccurrences.map((previous) => (
            <li key={previous.id}>
              <Link className={standaloneLinkClass} to={previous.href}>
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
      </Disclosure>
    </Panel>
  );
}
