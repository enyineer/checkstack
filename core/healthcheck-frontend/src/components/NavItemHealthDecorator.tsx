import React from "react";
import {
  readyData,
  useGlobalScopeOptional,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import type { NavItemDecoratorSlot } from "@checkstack/frontend-api";
import { StatusGlyph } from "@checkstack/ui";
import { TriageApi, verdictsFromGroups } from "@checkstack/triage-common";
import { HealthCheckApi } from "../api";
import { navDecoratorModel } from "./navDecorator.logic";

/**
 * The status glyph before a starred / recent system in the sidebar
 * (`NavItemDecoratorSlot`, resource type `catalog.system`). Every row asks for
 * the SAME bulk reads (all sibling ids, one request per band), so the queries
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
  // The triage verdict (open incidents, breaching SLOs): the same batched read
  // for every row, so the glyph agrees with Home and the Systems list.
  const triageClient = usePluginClient(TriageApi);
  const globalScope = useGlobalScopeOptional();
  const issues = readyData(
    triageClient.getIssues.useGatedQuery(
      {
        systemIds: [...siblingIds],
        environmentId: globalScope?.environmentId ?? null,
        includeAcknowledged: true,
        includeSnoozed: true,
      },
      { enabled: siblingIds.length > 0, staleTime: 30_000 },
    ),
  );
  const model = navDecoratorModel({
    statuses: data?.statuses,
    verdicts: issues ? verdictsFromGroups({ groups: issues.groups }) : undefined,
    systemId: resourceId,
  });
  if (!model) return <></>;
  return <StatusGlyph status={model.kind} size={10} label={model.label} />;
};
