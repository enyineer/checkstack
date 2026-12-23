import { loadErrorText } from "@checkstack/common";
import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AnomalyApi } from "@checkstack/anomaly-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { anomalyLandingLine } from "../pages/anomaliesPage.logic";

/**
 * Count on the Monitors landing card for Anomalies: open (confirmed or
 * suspicious, not suppressed) anomalies. One grouped count read, cached on
 * the shared platform cache. Renders nothing while loading or when denied, and
 * an explicit "could not be loaded" line on error (never a false all-clear).
 */
export const AnomalyLandingStat: React.FC = () => {
  const client = usePluginClient(AnomalyApi);
  const read = client.getAnomalyCounts.useGatedQuery({});
  const checksRead = usePluginClient(HealthCheckApi).getConfigurations.useGatedQuery({});
  // A failed count is not "No open anomalies": say it could not be loaded.
  if (read.state === "error") {
    return <span className="text-muted-foreground">{loadErrorText({ thing: "the anomalies" })}</span>;
  }
  if (read.state !== "ready") return <></>;
  const data = read.data;
  const open = data.active + data.suspicious;
  const line = anomalyLandingLine({
    open,
    checkCount: checksRead.state === "ready" ? checksRead.data.configurations.length : undefined,
  });
  return (
    <span className={line.tone === "degraded" ? "text-status-degraded-text" : undefined}>
      {line.text}
    </span>
  );
};
