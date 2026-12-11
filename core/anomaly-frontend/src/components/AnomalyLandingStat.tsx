import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AnomalyApi } from "@checkstack/anomaly-common";

/**
 * Count on the Monitors landing card for Anomalies: open (confirmed or
 * suspicious, not suppressed) anomalies. One grouped count read, cached on
 * the shared platform cache. Renders nothing while loading or on error.
 */
export const AnomalyLandingStat: React.FC = () => {
  const client = usePluginClient(AnomalyApi);
  const { data } = client.getAnomalyCounts.useGatedQuery({});
  if (!data) return <></>;
  const open = data.active + data.suspicious;
  return (
    <span className={open > 0 ? "text-status-degraded-text" : undefined}>
      {open === 0
        ? "No open anomalies"
        : `${open} open ${open === 1 ? "anomaly" : "anomalies"}`}
    </span>
  );
};
