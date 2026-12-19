import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AnomalyApi } from "@checkstack/anomaly-common";

/**
 * Count on the Monitors landing card for Anomalies: open (confirmed or
 * suspicious, not suppressed) anomalies. One grouped count read, cached on
 * the shared platform cache. Renders nothing while loading or when denied, and
 * an explicit "could not be loaded" line on error (never a false all-clear).
 */
export const AnomalyLandingStat: React.FC = () => {
  const client = usePluginClient(AnomalyApi);
  const read = client.getAnomalyCounts.useGatedQuery({});
  // A failed count is not "No open anomalies": say it could not be loaded.
  if (read.state === "error") {
    return <span className="text-muted-foreground">Anomalies could not be loaded.</span>;
  }
  if (read.state !== "ready") return <></>;
  const data = read.data;
  const open = data.active + data.suspicious;
  return (
    <span className={open > 0 ? "text-status-degraded-text" : undefined}>
      {open === 0
        ? "No open anomalies"
        : `${open} open ${open === 1 ? "anomaly" : "anomalies"}`}
    </span>
  );
};
