import { Link } from "react-router";
import { LinkBroken} from "lucide-react";
import {
  usePluginClient,
  usePluginQueryInvalidation,
} from "@checkstack/frontend-api";
import { incidentProblemLink } from "@checkstack/incident-common";
import {
  ProblemsApi,
  problemOpenedVerb,
  problemStateLabel,
  problemStateStatus,
  type ProblemSummary,
} from "@checkstack/problems-common";
import {
  Button,
  QueryErrorState,
  SectionCard,
  StatusBadge,
  formatRelativeTime,
  MetaLine,
  Panel,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import { IncidentApi } from "../api";

/**
 * The problems behind an incident: the ones it was opened from, linked by
 * hand, or silenced by its notification suppression. Only problems the viewer
 * may read are listed (the problems platform filters per kind), so a public
 * reader of the incident sees none. Renders nothing when there are none.
 */
export function IncidentLinkedProblems({ incidentId }: { incidentId: string }) {
  // Problems are never public: the gated read never fires for an anonymous
  // reader (denied renders nothing).
  const problemsClient = usePluginClient(ProblemsApi);
  const read = problemsClient.listLinkedProblems.useGatedQuery({
    linkTypeId: incidentProblemLink.id,
    objectId: incidentId,
  });
  if (read.state === "error") {
    return (
      <SectionCard title="Linked problems">
        <div className="p-4">
          <QueryErrorState
            error={read.error}
            resource="linked problems"
            onRetry={() => void read.refetch()}
          />
        </div>
      </SectionCard>
    );
  }
  // A secondary panel: absent when there is nothing linked, while loading, or
  // for a caller who may not read problems.
  if (read.state !== "ready" || read.data.problems.length === 0) return null;
  const problems = read.data.problems;

  return (
    <SectionCard title="Linked problems">
      <div className="grid gap-2 p-4">
        <p className="text-sm text-muted-foreground">
          Only your team sees them. When one recovers or comes back, an internal
          update says so; it is never published.
        </p>
        {problems.map((problem) => (
          <LinkedProblemRow key={problem.id} incidentId={incidentId} problem={problem} />
        ))}
      </div>
    </SectionCard>
  );
}

function LinkedProblemRow({
  incidentId,
  problem,
}: {
  incidentId: string;
  problem: ProblemSummary;
}) {
  const incidentClient = usePluginClient(IncidentApi);
  const refreshPlugin = usePluginQueryInvalidation();
  const unlink = incidentClient.unlinkProblem.useGatedMutation({
    gateInput: { incidentId },
    toast: { ok: "Problem removed.", fail: "Could not remove the problem" },
    onSuccess: () => {
      // The list comes from the problems plugin.
      void refreshPlugin(ProblemsApi);
    },
  });

  return (
    <Panel padding="sm" className="flex flex-wrap items-center gap-3 px-3">
      <StatusBadge status={problemStateStatus({ state: problem.state, severity: problem.severity })} size="sm" label={problemStateLabel({ state: problem.state })} />
      <div className="min-w-0 flex-1">
        <Link to={problem.href} className={cn(standaloneLinkClass, "font-medium")}>
          {problem.title}
        </Link>
        <MetaLine
          className="text-xs"
          facts={[
            problem.kindLabel,
            `${problemOpenedVerb({ problem })} ${formatRelativeTime(problem.openedAt)}`,
          ]}
        />
      </div>
      {unlink.allowed && (
        <Button
          variant="ghost"
          size="sm"
          disabled={unlink.isPending}
          onClick={() => unlink.mutate({ incidentId, problemId: problem.id })}
          aria-label={`Remove ${problem.title}`}
        >
          <LinkBroken className="h-4 w-4" />
        </Button>
      )}
    </Panel>
  );
}
