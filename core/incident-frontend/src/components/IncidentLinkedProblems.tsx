import { Link } from "react-router";
import { LinkBroken} from "lucide-react";
import {
  usePluginClient,
  useQueryClient,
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
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  QueryErrorState,
  StatusPill,
  formatRelativeTime,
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
    linkTypeId: incidentProblemLink.linkTypeId,
    objectId: incidentId,
  });
  if (read.state === "error") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Linked problems</CardTitle>
        </CardHeader>
        <CardContent>
          <QueryErrorState
            error={read.error}
            resource="linked problems"
            onRetry={() => void read.refetch()}
          />
        </CardContent>
      </Card>
    );
  }
  // A secondary panel: absent when there is nothing linked, while loading, or
  // for a caller who may not read problems.
  if (read.state !== "ready" || read.data.problems.length === 0) return null;
  const problems = read.data.problems;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Linked problems</CardTitle>
        <p className="text-sm text-muted-foreground">
          Internal: their recoveries and relapses are posted below as internal
          updates and never published.
        </p>
      </CardHeader>
      <CardContent className="grid gap-2">
        {problems.map((problem) => (
          <LinkedProblemRow key={problem.id} incidentId={incidentId} problem={problem} />
        ))}
      </CardContent>
    </Card>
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
  const queryClient = useQueryClient();
  const unlink = incidentClient.unlinkProblem.useGatedMutation({
    gateInput: { incidentId },
    toast: { ok: "Problem unlinked", fail: "Failed to unlink the problem" },
    onSuccess: () => {
      // The list comes from the problems plugin.
      void queryClient.invalidateQueries({ queryKey: [["problems"]] });
    },
  });

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card px-3 py-2">
      <StatusPill status={problemStateStatus({ state: problem.state, severity: problem.severity })} size="sm">
        {problemStateLabel({ state: problem.state })}
      </StatusPill>
      <div className="min-w-0 flex-1">
        <Link to={problem.href} className="font-medium text-primary hover:underline">
          {problem.title}
        </Link>
        <div className="text-xs text-muted-foreground">
          {problem.kindLabel} · {problemOpenedVerb({ problem })}{" "}
          {formatRelativeTime(problem.openedAt)}
        </div>
      </div>
      {unlink.allowed && (
        <Button
          variant="ghost"
          size="sm"
          disabled={unlink.isPending}
          onClick={() => unlink.mutate({ incidentId, problemId: problem.id })}
          aria-label={`Unlink ${problem.title}`}
        >
          <LinkBroken className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
