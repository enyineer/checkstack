import React from "react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { problemsRoutes } from "@checkstack/problems-common";
import { ProblemsList } from "@checkstack/problems-frontend";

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
}> = ({ environmentId }) => (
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
      emptyDescription="Nothing you can see is failing right now."
    />
  </section>
);
