import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { SloApi } from "@checkstack/slo-common";
import { countBreaching, sloLandingLine } from "../pages/sloIndex.logic";

/**
 * Count on the Monitors landing card for SLOs: how many objectives are
 * breaching. Reuses the SLOs index read (same query key, so opening the page
 * afterwards is instant). Renders nothing while loading or on error.
 */
export const SloLandingStat: React.FC = () => {
  const client = usePluginClient(SloApi);
  const read = client.listObjectives.useGatedQuery({});
  // Not ready (loading, denied, failed): no count, never "No SLOs breaching".
  if (read.state !== "ready") return <></>;
  const breaching = countBreaching({ objectives: read.data.objectives });
  const line = sloLandingLine({ total: read.data.objectives.length, breaching });
  return (
    <span className={line.tone === "down" ? "text-status-down-text" : undefined}>{line.text}</span>
  );
};
