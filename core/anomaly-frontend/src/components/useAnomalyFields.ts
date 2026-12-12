import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { useStrategySchemas } from "@checkstack/healthcheck-frontend";

import {
  anomalyFieldsFromResultSchema,
  type AnomalyCollectorInfo,
} from "./anomalyFields.logic";

export type { AnomalyFieldMeta } from "./fieldOverrideRow.logic";

/**
 * The anomaly-capable result fields of a check. Pass `strategyId` when it is
 * known (the editor's create mode has no saved check yet); otherwise it is read
 * from the saved check `configurationId`.
 */
export function useAnomalyFields({
  configurationId,
  strategyId,
}: {
  configurationId?: string;
  strategyId?: string;
}) {
  const healthCheckClient = usePluginClient(HealthCheckApi);

  // Field options for the editor: a failed/denied read leaves the neutral
  // fallback (no field rows to pick), never an empty-state claim.
  const hcConfig = readyData(
    healthCheckClient.getConfiguration.useGatedQuery(
      { id: configurationId ?? "" },
      { enabled: !!configurationId && !strategyId },
    ),
  );

  const effectiveStrategyId = strategyId ?? hcConfig?.strategyId ?? "";
  const { schemas } = useStrategySchemas(effectiveStrategyId);
  // Same query (and cache entry) `useStrategySchemas` reads: the check items'
  // names and declared field labels, so rows read "Status code" (HTTP
  // request), not a raw result path.
  const collectorDtos = readyData(
    healthCheckClient.getCollectors.useGatedQuery(
      { strategyId: effectiveStrategyId },
      { enabled: !!effectiveStrategyId },
    ),
  );

  const collectors = useMemo(() => {
    const out: Record<string, AnomalyCollectorInfo> = {};
    for (const dto of collectorDtos ?? []) {
      out[dto.id] = {
        displayName: dto.displayName,
        fieldLabels: Object.fromEntries(
          dto.result.assertable.map((field) => [field.field, field.label]),
        ),
      };
    }
    return out;
  }, [collectorDtos]);

  return useMemo(
    () =>
      schemas?.resultSchema
        ? anomalyFieldsFromResultSchema({ schema: schemas.resultSchema, collectors })
        : [],
    [schemas, collectors],
  );
}
