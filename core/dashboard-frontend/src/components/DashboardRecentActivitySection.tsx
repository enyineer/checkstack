import React, { useEffect, useMemo, useRef, useState } from "react";
import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { QueryErrorState, SectionCard, TerminalFeed } from "@checkstack/ui";
import {
  HEALTH_CHECK_RUN_COMPLETED,
  HealthCheckApi,
} from "@checkstack/healthcheck-common";
import { useSignal } from "@checkstack/signal-frontend";
import {
  addCompletedRuns,
  buildRecentActivity,
  type CompletedRun,
} from "../logic/recentActivity";
import { sectionAccess } from "../logic/sectionAccess";

const MAX_TERMINAL_ENTRIES = 8;
/** More than the feed shows: a run of a check the viewer may not see drops out. */
const MAX_REMEMBERED_RUNS = 40;
/** Runs that finish together are read together. */
const RUN_BATCH_MS = 1000;

/**
 * Dashboard section: the recent-activity terminal feed.
 *
 * Registered as a DashboardSlot extension with order 30 so it renders last.
 * The live signal only says which check ran where. The names and the status are
 * read through the API, which returns what this viewer may see.
 */
export const DashboardRecentActivitySection: React.FC = () => {
  const catalogClient = usePluginClient(CatalogApi);
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const accessApi = useApi(accessApiRef);
  // The feed shows health-check results: hidden from a visitor (e.g. an
  // anonymous one) whose role lacks the health check status rule.
  // Derived from the status procedure (keyed by system), so a team-scoped
  // user with a grant on some systems sees their systems' results too.
  const statusAccess = accessApi.useProcedureAccess(
    HealthCheckApi.contract.getBulkSystemHealthStatus,
  );
  // A visitor who is not signed in is only told that something ran, not what,
  // so the feed would stay empty for them.
  const signedIn = accessApi.useGateAccess({ signedIn: true }).allowed;
  const [runs, setRuns] = useState<CompletedRun[]>([]);

  // Names the systems, and decides whether the feed is worth showing (no
  // systems: no feed). A read that is not ready just hides the feed.
  const entities = catalogClient.getEntities.useGatedQuery(
    {},
    { staleTime: 30_000 },
  );
  const systemNames = useMemo(
    () =>
      new Map(
        entities.state === "ready"
          ? entities.data.systems.map((system) => [system.id, system.name])
          : [],
      ),
    [entities],
  );
  const environments = catalogClient.listEnvironments.useGatedQuery(
    {},
    { staleTime: 30_000 },
  );

  const pending = useRef<CompletedRun[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useSignal(HEALTH_CHECK_RUN_COMPLETED, (run) => {
    if (!systemNames.has(run.systemId)) return;
    pending.current.push({ ...run, receivedAt: new Date() });
    timer.current ??= setTimeout(() => {
      timer.current = undefined;
      const added = pending.current;
      pending.current = [];
      setRuns((previous) =>
        addCompletedRuns({ previous, added, limit: MAX_REMEMBERED_RUNS }),
      );
    }, RUN_BATCH_MS);
  });

  const systemIds = [...new Set(runs.map((run) => run.systemId))].toSorted();
  const statuses = healthCheckClient.getBulkSystemHealthStatus.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0, keepPrevious: true },
  );

  // Memoized: the feed scrolls down whenever it gets new entries.
  const entries = useMemo(
    () =>
      buildRecentActivity({
        runs,
        systemNames,
        statuses: statuses.state === "ready" ? statuses.data.statuses : {},
        environmentNames: new Map(
          environments.state === "ready"
            ? environments.data.map(({ id, name }) => [id, name])
            : [],
        ),
        limit: MAX_TERMINAL_ENTRIES,
      }),
    [runs, systemNames, statuses, environments],
  );

  if (!signedIn || sectionAccess(statusAccess) !== "shown") return null;
  if (systemNames.size === 0) return null;

  return (
    <SectionCard
      title="Recent activity"
      meta="Health checks as they run"
      className="@container"
    >
      {statuses.state === "error" ? (
        <QueryErrorState
          resource="recent activity"
          error={statuses.error}
          onRetry={statuses.refetch}
          compact
        />
      ) : (
        // The terminal flavor stays, inside the standard frame: the header is
        // every section's header, only the log lines are monospace.
        <TerminalFeed
          variant="bare"
          entries={entries}
          maxEntries={MAX_TERMINAL_ENTRIES}
          maxHeight="320px"
        />
      )}
    </SectionCard>
  );
};
