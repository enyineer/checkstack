import { SATELLITE_STATUS_CHANGED } from "@checkstack/satellite-common";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import type { SatelliteConnectionEntitySink } from "./satellite-ws-handler";

/**
 * The connect / disconnect edge of a satellite: stored first, then announced
 * so open pages refetch.
 */
export function createConnectionMirror({
  write,
  onConnected,
  signalService,
  logger,
}: {
  write: SatelliteConnectionEntitySink["mirror"];
  onConnected: SatelliteConnectionEntitySink["mirror"];
  signalService: Pick<SignalService, "broadcast">;
  logger: Logger;
}): SatelliteConnectionEntitySink {
  return {
    async mirror(edge) {
      await write(edge);
      try {
        await signalService.broadcast({
          signal: SATELLITE_STATUS_CHANGED,
          payload: { satelliteId: edge.satelliteId },
        });
      } catch (error) {
        // The stored state is right; a page refetches it later.
        logger.debug(
          `Could not announce the status of satellite ${edge.satelliteId}: ${extractErrorMessage(error)}`,
        );
      }
      if (edge.lastEvent === "connected") await onConnected(edge);
    },
  };
}
