import React from "react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import {
  ExtensionSlot,
  HomeTopSlot,
  accessApiRef,
  useApi,
  useGlobalScopeOptional,
  useReportHomeTopSettled,
} from "@checkstack/frontend-api";
import { triageContract } from "@checkstack/triage-common";
import { problemsContract, problemsRoutes } from "@checkstack/problems-common";
import { ProblemsList } from "@checkstack/problems-frontend";
import { PageLayout } from "@checkstack/ui";

/** Open problems shown on Home; the rest are one click away. */
export const HOME_PROBLEMS_LIMIT = 10;

/**
 * Home's "Open problems": every open, recovering or flapping problem the
 * caller can read in the top bar's environment, including those not about a
 * system (queue lag, a failing GitOps sync, a webhook endpoint) that the
 * per-system queue cannot show.
 */
export const HomeOpenProblems: React.FC<{
  environmentId: string | null | undefined;
}> = ({ environmentId }) => {
  // Problems are signed-in only: a guest's read would be refused, and an
  // empty list there reads as a false all-clear ("No open problems"). The
  // heading and its link show only to a caller the list procedure admits; the
  // list itself handles a failed read.
  const { allowed } = useApi(accessApiRef).useProcedureAccess(
    problemsContract.listProblems,
  );
  if (!allowed) return null;
  return (
    <section aria-labelledby="home-open-problems" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id="home-open-problems" className="text-base font-semibold">
          Open problems
        </h2>
        <Link
          to={resolveRoute(problemsRoutes.routes.list)}
          className="text-sm text-link underline-offset-2 hover:underline"
        >
          All problems
        </Link>
      </div>
      <ProblemsList
        {...(environmentId ? { environmentId } : {})}
        limit={HOME_PROBLEMS_LIMIT}
        emptyTitle="No open problems"
        // Home already states the overall verdict once; a second large
        // "nothing" box read as noise (UX critic M2).
        emptyVariant="line"
      />
    </section>
  );
};

/**
 * Home section for a caller who may NOT read the triage queue (neither the
 * issues rule nor a team grant on any system, e.g. a team member whose grants
 * cover only streams): the queue, which embeds {@link HomeOpenProblems}, is
 * hidden from them, yet they can still read the problems they may see. A
 * caller who gets the queue (the same `triage.getIssues` gate) sees the list
 * inside it, so this renders nothing for them (no duplicate).
 *
 * The queue's page header ("Needs attention") is Home's h1 for everyone who
 * gets the queue; for this caller (a stream-only team member) the section
 * carries the page title instead, so Home is never a page without one.
 * Like the queue it declares `pageTitle`, so it also renders Home's top cards
 * (e.g. the guest sign-in card) right under the title, never above it.
 */
export const HomeOpenProblemsSection: React.FC = () => {
  const accessApi = useApi(accessApiRef);
  const queue = accessApi.useProcedureAccess(triageContract.getIssues);
  // The section exists to show problems: a caller who may not read them (a
  // guest; problems are signed-in only) gets no section at all. The slot
  // declares the same read, so Home's shell renders the title for them.
  const problems = accessApi.useProcedureAccess(problemsContract.listProblems);
  const environmentId = useGlobalScopeOptional()?.environmentId;
  // This section stands in for the queue: once it renders (the queue is
  // refused), the top band is settled for the shell.
  const rendersContent = !(queue.loading || queue.allowed || !problems.allowed);
  useReportHomeTopSettled(rendersContent);
  if (queue.loading || queue.allowed || !problems.allowed) return null;
  return (
    <PageLayout title="Home" maxWidth="5xl">
      <ExtensionSlot slot={HomeTopSlot} />
      <HomeOpenProblems environmentId={environmentId} />
    </PageLayout>
  );
};
