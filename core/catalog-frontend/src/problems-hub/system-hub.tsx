import { extensionScope, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemTabIds,
  SystemTabsSlot,
  type SystemTabStateInput,
  type SystemTabState,
} from "@checkstack/catalog-common";
import { ProblemsApi, problemsRoutes } from "@checkstack/problems-common";
import { problemsTabState, systemProblemCountsInput } from "./problems-tab.logic";

const ext = extensionScope({ pluginId: "catalog", idPrefix: "problems" });

/**
 * Badge probe: one per-system count query. `getProblemCounts` applies every
 * kind's read gate on the server, so the count is exactly what the tab body
 * lists for this caller (no client-side read gate: problems have per-kind
 * gates, not one rule).
 */
function useProblemsTabState({ systemId, environmentId }: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(ProblemsApi);
  const query = client.getProblemCounts.useQuery(
    systemProblemCountsInput({ systemId, environmentId }),
    { enabled: systemId !== "" },
  );
  return problemsTabState({ counts: query.data, loading: query.isLoading });
}

/**
 * The system hub's Problems tab. Problems is a platform plugin and cannot
 * import the catalog, so the catalog (domain) mounts the platform's reusable
 * `ProblemsList` in its own slot.
 */
export const problemsSystemHubExtensions = [
  ext.slot(SystemTabsSlot, {
    id: "system-tab.problems",
    load: () =>
      import("./SystemProblemsTab").then((m) => ({
        default: m.SystemProblemsTab,
      })),
    metadata: {
      id: SystemTabIds.problems,
      label: "Problems",
      // Right after Overview: what is failing now comes first.
      order: 5,
      useTabState: useProblemsTabState,
      globalLink: () => ({
        href: resolveRoute(problemsRoutes.routes.list),
        label: "All problems",
      }),
    },
  }),
];
