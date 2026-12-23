import React from "react";
import {
  readyData,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import {
  SystemStateBadgesSlot,
  systemBadgeOrderClass,
} from "@checkstack/catalog-common";
import { SLO_TIER_LABEL } from "@checkstack/slo-common";
import { SloApi } from "../api";
import { StatusBadge, type StatusBadgeProps } from "@checkstack/ui";
import { useSloBadgeDataOptional } from "./SloBadgeDataProvider";

type Props = SlotContext<typeof SystemStateBadgesSlot>;

const SloBadge: React.FC<Pick<StatusBadgeProps, "status" | "label">> = ({
  status,
  label,
}) => (
  <StatusBadge
    status={status}
    size="sm"
    label={label}
    className={systemBadgeOrderClass({ status })}
  />
);

/**
 * Badge displaying if a system's SLO is missed, losing time now or at risk.
 * Rendered in SystemStateBadgesSlot on the catalog/dashboard.
 *
 * On the catalog browse view a `SloBadgeDataProvider` (installed via
 * `CatalogBrowseDataBoundarySlot`) bulk-fetches every visible system's
 * objectives; when present, this badge reads them from context and disables its
 * own per-system query, so the browse view issues no per-row RPC. On surfaces
 * without that provider (e.g. the system detail page) the fallback per-system
 * query runs exactly as before.
 *
 * Realtime updates arrive via SignalAutoInvalidator on `[["slo"]]`.
 */
export const SystemSloBadge: React.FC<Props> = ({ system }) => {
  const sloClient = usePluginClient(SloApi);
  const badgeCtx = useSloBadgeDataOptional();

  // A badge only flags a problem; a failed or denied read shows no badge
  // (it never claims a healthy state), so the ready data is enough here.
  const ownData = readyData(
    sloClient.getObjectivesForSystem.useGatedQuery(
      { systemId: system?.id ?? "" },
      { enabled: !!system?.id && !badgeCtx },
    ),
  );

  const data = badgeCtx ? badgeCtx.getObjectives(system?.id ?? "") : ownData;

  if (!data || data.length === 0) return;

  // Determine worst status across all SLOs for this system
  const hasBreaching = data.some((item) => item.status.isBreaching);
  const hasDegraded = data.some((item) => item.status.hasOpenDowntime);
  const hasAtRisk = data.some(
    (item) => item.status.errorBudgetRemainingPercent <= 20,
  );

  if (hasBreaching) return <SloBadge status="down" label={SLO_TIER_LABEL.breaching} />;
  if (hasDegraded) return <SloBadge status="degraded" label={SLO_TIER_LABEL.degraded} />;
  if (hasAtRisk) return <SloBadge status="degraded" label={SLO_TIER_LABEL["at-risk"]} />;

  return;
};
