import { useMemo } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { useStrategySchemas } from "@checkstack/healthcheck-frontend";

import { anomalyFieldsFromResultSchema } from "./anomalyFields.logic";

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

  const { data: hcConfig } = healthCheckClient.getConfiguration.useQuery(
    { id: configurationId ?? "" },
    { enabled: !!configurationId && !strategyId }
  );

  const { schemas } = useStrategySchemas(strategyId ?? hcConfig?.strategyId ?? "");

  return useMemo(
    () => (schemas?.resultSchema ? anomalyFieldsFromResultSchema({ schema: schemas.resultSchema }) : []),
    [schemas],
  );
}
