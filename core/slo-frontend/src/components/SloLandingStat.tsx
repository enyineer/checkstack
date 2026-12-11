import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { SloApi } from "@checkstack/slo-common";
import { countBreaching } from "../pages/sloIndex.logic";

/**
 * Count on the Monitors landing card for SLOs: how many objectives are
 * breaching. Reuses the SLOs index read (same query key, so opening the page
 * afterwards is instant). Renders nothing while loading or on error.
 */
export const SloLandingStat: React.FC = () => {
  const client = usePluginClient(SloApi);
  const { data } = client.listObjectives.useGatedQuery({});
  if (!data) return <></>;
  const breaching = countBreaching({ objectives: data.objectives });
  return (
    <span className={breaching > 0 ? "text-status-down-text" : undefined}>
      {breaching === 0
        ? "No SLOs breaching"
        : `${breaching} ${breaching === 1 ? "SLO" : "SLOs"} breaching`}
    </span>
  );
};
