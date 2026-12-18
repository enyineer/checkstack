import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { SatelliteApi } from "@checkstack/satellite-common";
import type { CapabilityMeta } from "./capabilities";

const NONE: readonly CapabilityMeta[] = [];

/**
 * The capability descriptions plugins contribute (label + explainer per
 * advertised id). Empty while loading or when the read is denied: badges then
 * show raw ids, which is the documented graceful fallback.
 */
export function useCapabilityDescriptions(): readonly CapabilityMeta[] {
  const client = usePluginClient(SatelliteApi);
  const query = client.listCapabilityDescriptions.useGatedQuery();
  return readyData(query)?.capabilities ?? NONE;
}
