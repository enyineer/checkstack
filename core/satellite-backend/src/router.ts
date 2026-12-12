import { satelliteContract } from "@checkstack/satellite-common";
import {
  type Logger,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import type { SatelliteService } from "./service";
import type { SatelliteLivenessCache } from "./liveness-cache";
import type { SatelliteLifecycle } from "./satellite-lifecycle";

/**
 * RPC router for satellite management.
 * Implements the satelliteContract from satellite-common using oRPC's
 * implement pattern with autoAuthMiddleware.
 *
 * Every create / update / delete goes through the shared
 * {@link SatelliteLifecycle} (also used by the GitOps `Satellite` kind); the
 * router only maps "not found" to an ORPC error.
 */
export function createSatelliteRouter(props: {
  service: SatelliteService;
  lifecycle: SatelliteLifecycle;
  logger: Logger;
  /**
   * Short-TTL cache for the online-id list. The health-check executor asks per
   * tick of every satellite-only check, so the uncached full scan behind this
   * would scale with the number of such checks.
   */
  livenessCache: SatelliteLivenessCache;
}) {
  const { service, lifecycle, logger, livenessCache } = props;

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
      const { satellite, plaintextToken } = await lifecycle.createSatellite({
        input,
        caller: "rpc",
      });
      return { satellite, token: plaintextToken };
    }),

    deleteSatellite: os.deleteSatellite.handler(async ({ input }) => {
      await lifecycle.deleteSatellite({ id: input.id, caller: "rpc" });
    }),

    updateSatellite: os.updateSatellite.handler(async ({ input }) => {
      const updated = await lifecycle.updateSatellite({ input, caller: "rpc" });
      if (!updated) {
        throw notFound("Satellite", { id: input.id });
      }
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
