import React, { useEffect } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import type { System } from "@checkstack/catalog-common";
import { SloApi } from "../api";
import { sloRoutes } from "@checkstack/slo-common";
import { resolveRoute } from "@checkstack/common";
import { ErrorBudgetBar } from "./ErrorBudgetBar";
import { BurnRateIndicator } from "./BurnRateIndicator";
import { DetailCard, formatPercent } from "@checkstack/ui";
import { Target } from "lucide-react";
import { Link } from "react-router";

/**
 * Rendered both as the hub's SLOs tab body (`SystemTabsSlot`) and as an
 * Overview card (`SystemOverviewCardsSlot`); only the Overview passes
 * `onLoadingChange`.
 */
interface Props {
  system: System;
  onLoadingChange?: (sourceId: string, loading: boolean) => void;
}

/**
 * Compact SLO card: objectives with error budget bars in a minimal layout;
 * self-hides when the system has no objectives.
 */
export const SystemSloPanel: React.FC<Props> = ({ system, onLoadingChange }) => {
  const sloClient = usePluginClient(SloApi);

  const { data: objectives, isLoading } =
    sloClient.getObjectivesForSystem.useQuery(
      { systemId: system?.id ?? "" },
      { enabled: !!system?.id },
    );

  // Report load state so the Overview reveals all its cards together instead
  // of each popping in as its own fetch settles.
  useEffect(() => {
    onLoadingChange?.("slo.panel", isLoading);
  }, [isLoading, onLoadingChange]);

  if (!objectives || objectives.length === 0) return;

  return (
    <DetailCard className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-border/50 px-[var(--d-pad)] py-3">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">SLO</span>
        </div>
      </div>
      <div className="divide-y divide-border/50">
        {objectives.map((item) => (
          <Link
            key={item.objective.id}
            to={resolveRoute(sloRoutes.routes.detail, {
              sloId: item.objective.id,
            })}
            className="flex items-center gap-3 px-[var(--d-pad)] py-2.5 transition-colors hover:bg-muted/50 no-underline"
          >
            <div className="flex items-center gap-2 min-w-0 shrink-0">
              <span className="text-xs font-medium whitespace-nowrap">
                {item.objective.target}% / {item.objective.windowDays}d
              </span>
              <BurnRateIndicator burnRate={item.status.burnRate} />
            </div>
            <div className="flex-1 min-w-0">
              <ErrorBudgetBar
                consumedPercent={
                  100 - item.status.errorBudgetRemainingPercent
                }
                warningThreshold={
                  item.objective.burnRateThresholds.warningPercent
                }
                criticalThreshold={
                  item.objective.burnRateThresholds.criticalPercent
                }
              />
            </div>
            <span className="text-xs text-muted-foreground whitespace-nowrap shrink-0">
              {item.status.currentAvailability === null
                ? "—"
                : formatPercent(item.status.currentAvailability, {
                    alreadyPercent: true,
                    fractionDigits: 3,
                  })}
            </span>
          </Link>
        ))}
      </div>
    </DetailCard>
  );
};
