import {
  satelliteContract,
  SATELLITE_STATUS_CHANGED,
} from "@checkstack/satellite-common";
import {
  type Logger,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import type { SignalService } from "@checkstack/signal-common";
import type { SatelliteService } from "./service";
import type { SatelliteLivenessCache } from "./liveness-cache";

/**
 * RPC router for satellite management.
 * Implements the satelliteContract from satellite-common using oRPC's
 * implement pattern with autoAuthMiddleware.
 */
export function createSatelliteRouter(props: {
  service: SatelliteService;
  signalService: SignalService;
  logger: Logger;
  /**
   * Short-TTL cache for the online-id list. The health-check executor asks per
   * tick of every satellite-only check, so the uncached full scan behind this
   * would scale with the number of such checks.
   */
  livenessCache: SatelliteLivenessCache;
  /** Removes the deleted satellite's problems (its "Satellite offline" history). */
  onSatelliteDeleted?: (args: { satelliteId: string }) => Promise<void>;
}) {
  const { service, signalService, logger, livenessCache, onSatelliteDeleted } = props;

  const os = implementContract(satelliteContract);

  return os.router({
    listSatellites: os.listSatellites.handler(async () => {
      const satellites = await service.listSatellites();
      return { satellites };
    }),

    getSatellite: os.getSatellite.handler(async ({ input }) => {
      const satellite = await service.getSatellite(input.id);
       
      return satellite ?? null;
    }),

    createSatellite: os.createSatellite.handler(async ({ input }) => {
      const { satellite, plaintextToken } =
        await service.createSatellite(input);

      logger.info(
        `Satellite created: ${satellite.name} (${satellite.region})`,
      );

      return { satellite, token: plaintextToken };
    }),

    deleteSatellite: os.deleteSatellite.handler(async ({ input }) => {
      const satellite = await service.getSatellite(input.id);
      if (!satellite) return;

      await service.deleteSatellite(input.id);
      await onSatelliteDeleted?.({ satelliteId: input.id });

      logger.info(
        `Satellite deleted: ${satellite.name} (${satellite.region})`,
      );

      // Signal status change (satellite gone)
      await signalService.broadcast(SATELLITE_STATUS_CHANGED, {
        satelliteId: input.id,
        status: "offline",
        name: satellite.name,
        region: satellite.region,
      });
    }),

    updateSatellite: os.updateSatellite.handler(async ({ input }) => {
      const updated = await service.updateSatelliteMetadata(input);
      if (!updated) {
        throw notFound("Satellite", { id: input.id });
      }
      logger.info(`Satellite metadata updated: ${updated.name}`);
      return updated;
    }),

    rotateSatelliteToken: os.rotateSatelliteToken.handler(async ({ input }) => {
      const result = await service.rotateSatelliteToken(input.id);
      if (!result) {
        throw notFound("Satellite", { id: input.id });
      }
      logger.info(`Satellite token rotated: ${result.satellite.name}`);
      return { satellite: result.satellite, token: result.plaintextToken };
    }),

    getOnlineSatelliteIds: os.getOnlineSatelliteIds.handler(async () => {
      const satelliteIds = await livenessCache.getOnlineIds(() =>
        service.getOnlineSatelliteIds(),
      );
      return { satelliteIds };
    }),
  });
}
