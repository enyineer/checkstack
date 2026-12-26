import { extensionScope } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemTabIds, defineSystemTab, pluginMetadata } from "@checkstack/catalog-common";
import {
  ProblemsApi,
  problemsContract,
  problemsRoutes,
} from "@checkstack/problems-common";
import { problemsTabState, systemProblemCountsInput } from "./problems-tab.logic";

const ext = extensionScope({ plugin: pluginMetadata, idPrefix: "problems" });

/**
 * The system hub's Problems tab. Problems is a platform plugin and cannot
 * import the catalog, so the catalog (domain) mounts the platform's reusable
 * `ProblemsList` in its own slot.
 *
 * Badge probe: one per-system count query. `getProblemCounts` applies every
 * kind's read gate on the server, so the count is exactly what the tab body
 * lists for this caller (the procedure is ruleless and signed-in-only, so the
 * derived gate is "signed in"; a failed count keeps the tab visible so its
 * body can show the error).
 */
export const problemsSystemHubExtensions = [
  defineSystemTab({
    scope: ext,
    extensionId: "system-tab.problems",
    id: SystemTabIds.problems,
    label: "Problems",
    // Right after Overview: what is failing now comes first.
    order: 5,
    emptyState: {
      title: "No open problems",
      things: "open problems",
      description: "Nothing is failing on this system right now.",
    },
    // The body lists the problems the badge counts.
    reads: [problemsContract.listProblems],
    source: {
      api: ProblemsApi,
      procedure: "getProblemCounts",
      input: ({ systemId, environmentId }) =>
        systemProblemCountsInput({ systemId, environmentId }),
      state: ({ data, loading }) => problemsTabState({ counts: data, loading }),
    },
    load: () =>
      import("./SystemProblemsTab").then((m) => ({
        default: m.SystemProblemsTab,
      })),
    globalLink: () => ({
      href: resolveRoute(problemsRoutes.routes.list),
      label: "All problems",
    }),
  }),
];
