import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";

/**
 * Health check names by id, so an SLO that follows one check can say which.
 * Names only label rows: a caller who may not read checks gets an empty map
 * and the SLO falls back to a generic phrase instead of failing.
 */
export function useCheckNames(): ReadonlyMap<string, string> {
  const client = usePluginClient(HealthCheckApi);
  const data = readyData(client.getConfigurations.useGatedQuery({}));
  return useMemo(
    () =>
      new Map(
        (data?.configurations ?? []).map((check) => [check.id, check.name]),
      ),
    [data],
  );
}
