import React from "react";
import { readyData, usePluginClient, type SlotContext } from "@checkstack/frontend-api";
import type { NavItemDecoratorSlot } from "@checkstack/frontend-api";
import { StatusGlyph } from "@checkstack/ui";
import { HealthCheckApi } from "../api";
import { navDecoratorModel } from "./navDecorator.logic";

/**
 * The status glyph before a starred / recent system in the sidebar
 * (`NavItemDecoratorSlot`, resource type `catalog.system`). Every row asks for
 * the SAME bulk read (all sibling ids, one request per band), so the queries
 * dedupe to one and there is no per-row fetch. Realtime updates arrive through
 * the signal auto-invalidator like every other healthcheck query.
 */
export const NavItemHealthDecorator: React.FC<
  SlotContext<typeof NavItemDecoratorSlot>
> = ({ resourceId, siblingIds }) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  // `readyData`: a status glyph only; no glyph while unknown.
  const data = readyData(
    healthCheckClient.getBulkSystemHealthStatus.useGatedQuery(
      { systemIds: [...siblingIds] },
      { enabled: siblingIds.length > 0, staleTime: 30_000 },
    ),
  );
  const model = navDecoratorModel({
    statuses: data?.statuses,
    systemId: resourceId,
  });
  if (!model) return <></>;
  return <StatusGlyph status={model.kind} size={10} label={model.label} />;
};
