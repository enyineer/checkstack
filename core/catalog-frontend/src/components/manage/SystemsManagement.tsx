import { useMemo, useState } from "react";
import {
  readyData,
  useGlobalScopeOptional,
  usePluginClient,
} from "@checkstack/frontend-api";
import { CatalogApi, type CatalogHealthStatuses } from "@checkstack/catalog-common";
import { TriageApi } from "@checkstack/triage-common";
import { CatalogBrowseHealth } from "../browse/CatalogBrowseHealth";
import { resolveSystemStatuses } from "../systems/systemsTable.logic";
import { CatalogManagement } from "./CatalogManagement";
import { SystemsTab } from "./SystemsTab";

/**
 * The Systems page in its Configure mode: the management list with the health
 * of each system in the environment of the top bar. Groups and environments
 * have no health, so their pages mount {@link CatalogManagement} without it.
 */
export const SystemsManagement = () => {
  const catalogClient = usePluginClient(CatalogApi);
  // The list's own read; the query is shared with CatalogManagement.
  const systemsData = readyData(catalogClient.listSystems.useGatedQuery({}));
  const systems = useMemo(() => systemsData?.systems ?? [], [systemsData]);
  const systemIds = useMemo(() => systems.map((s) => s.id), [systems]);

  // Reported by the optional CatalogBrowseHealthSlot filler, `null` until then.
  const [statuses, setStatuses] = useState<CatalogHealthStatuses | null>(null);
  // While it still loads, rows show a placeholder instead of badges popping in.
  const [loading, setLoading] = useState(false);

  // The same one status per system the Systems table shows (issue verdict plus
  // check health), so the status leads with the word ("Down") even when an
  // incident or SLO, not a check, took the system down.
  const triageClient = usePluginClient(TriageApi);
  const environmentId = useGlobalScopeOptional()?.environmentId ?? null;
  const issuesData = readyData(
    triageClient.getIssues.useGatedQuery({
      scope: "all",
      environmentId,
      includeAcknowledged: true,
      includeSnoozed: true,
    }),
  );
  const resolvedStatuses = useMemo(
    () =>
      statuses === null
        ? undefined
        : resolveSystemStatuses({
            systems,
            statuses,
            verdicts: issuesData
              ? new Map(issuesData.groups.map((g) => [g.systemId, g.status]))
              : undefined,
          }),
    [statuses, systems, issuesData],
  );

  return (
    <>
      {systems.length > 0 && (
        <CatalogBrowseHealth
          systemIds={systemIds}
          onStatuses={setStatuses}
          onLoading={setLoading}
        />
      )}
      <CatalogManagement
        section="systems"
        healthStatuses={statuses ?? undefined}
        renderSystems={(props) => (
          <SystemsTab
            {...props}
            healthLoading={loading}
            resolvedStatuses={resolvedStatuses}
          />
        )}
      />
    </>
  );
};
