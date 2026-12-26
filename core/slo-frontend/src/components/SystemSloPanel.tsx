import React, { useEffect } from "react";
import { Link } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import type { System } from "@checkstack/catalog-common";
import { sloDowntimeLeftPercent, sloRoutes } from "@checkstack/slo-common";
import { resolveRoute } from "@checkstack/common";
import { KpiValue, NO_VALUE, Panel, QueryBoundary, SloScale, StatusGlyph, cn, touchTargetHeight } from "@checkstack/ui";
import { SloApi } from "../api";
import { buildSloCards, type SloCardModel } from "./sloCards.logic";

/**
 * Rendered both as the hub's SLOs tab body (`SystemTabsSlot`) and as an
 * Overview card (`SystemOverviewCardsSlot`); only the Overview passes
 * `onLoadingChange`.
 */
interface Props {
  system: System;
  onLoadingChange?: (sourceId: string, loading: boolean) => void;
}

/** One SLO: glyph + name, the big availability, the downtime-left ruler, a note. */
const SloCard: React.FC<{ card: SloCardModel }> = ({ card }) => (
  <Panel
    as="section"
    padding="lg"
    data-testid="system-slo-card"
    className="flex min-w-0 flex-col gap-2"
  >
    <Link
      to={resolveRoute(sloRoutes.routes.detail, { sloId: card.id })}
      className={cn("flex min-w-0 items-baseline gap-2 text-sm text-muted-foreground no-underline hover:text-foreground [@media(pointer:coarse)]:items-center", touchTargetHeight)}
    >
      <StatusGlyph status={card.status} />
      <span className="min-w-0 break-words">
        {card.name} · {card.targetLabel}
      </span>
    </Link>
    <KpiValue
      size="lg"
      value={card.value ?? NO_VALUE}
      unit={card.value === null ? undefined : "%"}
    />
    <SloScale
      remainingPercent={card.remainingPercent}
      status={card.status}
      // A missed SLO is Degraded on the system page, the outline included.
      className={card.remainingPercent === null || card.remainingPercent > 0 ? undefined : "ring-status-degraded"}
      ariaLabel={
        card.remainingPercent === null
          ? `${card.name}: no data yet`
          : `${card.name}: ${sloDowntimeLeftPercent({ remainingPercent: card.remainingPercent })}% of the allowed downtime left`
      }
    />
    <p className="text-sm text-muted-foreground">{card.note}</p>
  </Panel>
);

/**
 * SLO cards side by side (two columns from `md`): each objective shows its
 * current availability and the downtime left as a graduated ruler in the SLO's
 * status color. Self-hides when the system has no objectives (the tab then
 * shows its own empty state) or the caller may not read them; a FAILED read
 * shows the error, never the empty state.
 */
export const SystemSloPanel: React.FC<Props> = ({ system, onLoadingChange }) => {
  const sloClient = usePluginClient(SloApi);

  const objectives = sloClient.getObjectivesForSystem.useGatedQuery(
    { systemId: system?.id ?? "" },
    { enabled: !!system?.id },
  );
  const loading = objectives.state === "loading";

  // Report load state so the Overview reveals all its cards together instead
  // of each popping in as its own fetch settles.
  useEffect(() => {
    onLoadingChange?.("slo.panel", loading);
  }, [loading, onLoadingChange]);

  return (
    <QueryBoundary query={objectives} resource="SLOs" loading={<></>}>
      {(items) => {
        const cards = buildSloCards({ items });
        if (cards.length === 0) return;
        return (
          <div
            className="grid gap-3 md:grid-cols-2"
            data-testid="system-slo-cards"
          >
            {cards.map((card) => (
              <SloCard key={card.id} card={card} />
            ))}
          </div>
        );
      }}
    </QueryBoundary>
  );
};
