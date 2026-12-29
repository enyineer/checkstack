import React, { useState } from "react";
import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { formatNumber, SectionCard, TerminalFeed, type TerminalEntry, type Tone } from "@checkstack/ui";
import {
  HEALTH_CHECK_RUN_COMPLETED,
  HealthCheckApi,
} from "@checkstack/healthcheck-common";
import { useSignal } from "@checkstack/signal-frontend";
import { buildRunActivityContent } from "../logic/recentActivity";
import { sectionAccess } from "../logic/sectionAccess";

const MAX_TERMINAL_ENTRIES = 8;

const statusToTone = (
  status: string,
): Tone => {
  switch (status) {
    case "healthy": {
      return "success";
    }
    case "degraded": {
      return "warning";
    }
    case "unhealthy": {
      return "danger";
    }
    default: {
      return "neutral";
    }
  }
};

/**
 * Dashboard section: the recent-activity terminal feed.
 *
 * Registered as a DashboardSlot extension with order 30 so it renders last.
 * Self-contained: subscribes to health-check-run signals to populate the feed
 * and fetches the entities query (react-query dedupes) only to gate on
 * systems existing - the feed is meaningless on a fresh install.
 */
export const DashboardRecentActivitySection: React.FC = () => {
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  // The feed shows health-check results: hidden from a visitor (e.g. an
  // anonymous one) whose role lacks the health check status rule.
  // Derived from the status procedure (keyed by system), so a team-scoped
  // user with a grant on some systems sees their systems' results too.
  const statusAccess = accessApi.useProcedureAccess(
    HealthCheckApi.contract.getBulkSystemHealthStatus,
  );
  // The feed is filled by live results, which a visitor who is not signed in
  // does not receive: it would stay empty for them.
  const signedIn = accessApi.useGateAccess({ signedIn: true }).allowed;
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);

  // Only decides whether the feed is worth showing (no systems: no feed). It
  // renders no empty state, so a read that is not ready just hides the feed.
  const entities = catalogClient.getEntities.useGatedQuery(
    {},
    { staleTime: 30_000 },
  );
  const systemsCount =
    entities.state === "ready" ? entities.data.systems.length : 0;

  useSignal(
    HEALTH_CHECK_RUN_COMPLETED,
    ({
      systemId,
      systemName,
      configurationId,
      configurationName,
      environmentId,
      environmentName,
      status,
      latencyMs,
    }) => {
      const newEntry: TerminalEntry = {
        id: `${systemId}:${configurationId}:${environmentId ?? "envless"}:${crypto.randomUUID()}`,
        timestamp: new Date(),
        content: buildRunActivityContent({
          systemName,
          configurationName,
          status,
          environmentName,
        }),
        tone: statusToTone(status),
        suffix: latencyMs === undefined ? undefined : `${formatNumber(latencyMs)} ms`,
      };
      setTerminalEntries((prev) =>
        [newEntry, ...prev].slice(0, MAX_TERMINAL_ENTRIES),
      );
    },
  );

  if (!signedIn || sectionAccess(statusAccess) !== "shown") return null;
  if (systemsCount === 0) return null;

  return (
    <SectionCard
      title="Recent activity"
      meta="Health-check runs as they complete"
      className="@container"
    >
      {/* The terminal flavor stays, inside the standard frame: the header is
          every section's header, only the log lines are monospace. */}
      <TerminalFeed
        variant="bare"
        entries={terminalEntries}
        maxEntries={MAX_TERMINAL_ENTRIES}
        maxHeight="320px"
      />
    </SectionCard>
  );
};
