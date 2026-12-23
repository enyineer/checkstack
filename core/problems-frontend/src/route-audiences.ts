import type { GateMatrixExpectation } from "@checkstack/test-utils-frontend";
import { problemsRoutes } from "@checkstack/problems-common";

/**
 * Who may open each page, by dev persona (`checkstack-dev --as <persona>`):
 *
 * - `admin`  every access rule
 * - `editor` the Viewer role plus a team grant to create and edit
 * - `viewer` read-only global rules, no team
 * - `guest`  signed out
 *
 * `gates.test.ts` checks this object without a browser (it evaluates each
 * route's gate for each persona). When you change a route's `gate`, change
 * its audience here.
 */
export const routeAudiences = {
  [problemsRoutes.routes.list.id]: ["admin", "editor", "viewer"],
  [problemsRoutes.routes.detail.id]: ["admin", "editor", "viewer"],
  // Settings > Platform > Problem settings (retention): changing it is admin-only.
  [problemsRoutes.routes.problems.id]: ["admin"],
  [problemsRoutes.routes.problemsSection.id]: ["admin"],
} as const satisfies GateMatrixExpectation;
