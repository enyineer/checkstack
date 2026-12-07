import React, { useEffect, useMemo } from "react";
import {
  accessApiRef,
  useApi,
  usePluginClient,
  type SlotContext,
  type AppStatusSlot,
} from "@checkstack/frontend-api";
import { worstStatus, type StatusKind } from "@checkstack/common";
import { CatalogApi, catalogAccess } from "@checkstack/catalog-common";
import {
  healthStatusToKind,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import { HealthCheckApi } from "../api";

/** Source id this filler reports under. */
export const HEALTH_FAVICON_SOURCE_ID = "healthcheck";

/**
 * Worst health across systems, as a status kind. Systems whose checks never
 * ran map to `nodata`; the shell decides that `nodata` does not drive the
 * favicon. Returns `undefined` for an empty fleet.
 */
export function worstSystemHealth({
  statuses,
}: {
  statuses: Record<string, { status: SystemHealthStatus }>;
}): StatusKind | undefined {
  return worstStatus({
    statuses: Object.values(statuses).map((s) =>
      healthStatusToKind({ status: s.status }),
    ),
  });
}

/**
 * Headless {@link AppStatusSlot} filler: reports the worst system health the
 * user can see, so the browser tab's favicon can show a degraded / down
 * glyph. One bulk health query over the visible systems (the same queries the
 * dashboard runs, so react-query dedupes them); `SYSTEM_STATUS_CHANGED`
 * invalidates healthcheck queries through the signal auto-invalidator, so the
 * favicon follows transitions live.
 *
 * Health only: this is the documented fallback until a cross-domain triage
 * aggregate exists.
 */
export const HealthFaviconStatusSource: React.FC<
  SlotContext<typeof AppStatusSlot>
> = ({ reportStatus }) => {
  const accessApi = useApi(accessApiRef);
  const { allowed: canReadCatalog } = accessApi.useAccess(
    catalogAccess.system.read,
  );
  const catalogClient = usePluginClient(CatalogApi);
  const healthClient = usePluginClient(HealthCheckApi);

  const { data: entities } = catalogClient.getEntities.useQuery(
    {},
    { enabled: canReadCatalog, staleTime: 30_000 },
  );
  const systemIds = useMemo(
    () => (entities?.systems ?? []).map((s) => s.id),
    [entities],
  );
  const { data } = healthClient.getBulkSystemHealthStatus.useQuery(
    { systemIds },
    { enabled: systemIds.length > 0, staleTime: 30_000 },
  );

  const status = useMemo(
    () => (data ? worstSystemHealth({ statuses: data.statuses }) : undefined),
    [data],
  );

  useEffect(() => {
    reportStatus(HEALTH_FAVICON_SOURCE_ID, status);
  }, [reportStatus, status]);

  useEffect(
    () => () => reportStatus(HEALTH_FAVICON_SOURCE_ID),
    [reportStatus],
  );

  return null;
};
