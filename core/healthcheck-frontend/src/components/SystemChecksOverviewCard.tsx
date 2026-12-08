import React, { useEffect } from "react";
import { Link } from "react-router";
import { usePluginClient, type SlotContext } from "@checkstack/frontend-api";
import { resolveRoute, STATUS_WORD } from "@checkstack/common";
import { SystemOverviewCardsSlot } from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { StatusGlyph } from "@checkstack/ui";
import { overviewCheckRows } from "../system-hub.logic";

type Props = SlotContext<typeof SystemOverviewCardsSlot>;

const MAX_ROWS = 6;

/**
 * Overview card of the system hub: the system's checks, worst first, each
 * linking to its check page. Renders nothing for a system without checks.
 */
export const SystemChecksOverviewCard: React.FC<Props> = ({
  system,
  tabHref,
  onLoadingChange,
}) => {
  const client = usePluginClient(HealthCheckApi);
  const { data, isLoading } = client.getSystemHealthOverview.useQuery({
    systemId: system.id,
  });

  useEffect(() => {
    onLoadingChange("healthcheck.checks-card", isLoading);
  }, [isLoading, onLoadingChange]);

  const checks = data?.checks ?? [];
  if (checks.length === 0) return null;
  const { rows, hidden } = overviewCheckRows({ checks, limit: MAX_ROWS });
  const healthy = checks.filter(
    (check) => !check.paused && check.status === "healthy",
  ).length;

  return (
    <section
      className="rounded-lg border border-border bg-card"
      data-testid="system-checks-card"
    >
      <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <h3 className="text-sm font-semibold text-foreground">
          Checks
          <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
            {healthy} of {checks.length} checks up
          </span>
        </h3>
        <Link
          to={tabHref}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          View all
        </Link>
      </header>
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              to={resolveRoute(healthcheckRoutes.routes.historyDetail, {
                systemId: system.id,
                configurationId: row.id,
              })}
              className="flex items-center gap-2 px-4 py-2 no-underline hover:bg-muted"
            >
              <StatusGlyph status={row.status} />
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                {row.name}
              </span>
              <span className="text-xs text-muted-foreground">
                {STATUS_WORD[row.status]}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {hidden} more
        </p>
      )}
    </section>
  );
};
