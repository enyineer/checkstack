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
import { SLO_TIER_LABEL, classifySloStatus } from "@checkstack/slo-common";
import { SloApi } from "../api";
import { StatusBadge } from "@checkstack/ui";
import { useSloBadgeDataOptional } from "./SloBadgeDataProvider";

type Props = SlotContext<typeof SystemStateBadgesSlot>;

/** The tiers a system shows, worst first. */
const PROBLEM_TIERS = ["breaching", "degraded", "at-risk"] as const;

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

  // The worst SLO decides. It is Degraded at most: an SLO never makes a system
  // Down (see `deriveSloSignal`).
  const tiers = new Set(data.map((item) => classifySloStatus(item.status)));
  const worst = PROBLEM_TIERS.find((tier) => tiers.has(tier));
  if (!worst) return;
  return (
    <StatusBadge
      status="degraded"
      size="sm"
      label={SLO_TIER_LABEL[worst]}
      className={systemBadgeOrderClass({ status: "degraded" })}
    />
  );
};
