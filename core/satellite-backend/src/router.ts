import { satelliteContract } from "@checkstack/satellite-common";
import { implementContract, notFound, type PlatformInfo } from "@checkstack/backend-api";
import { resolveText, type Logger } from "@checkstack/common";
import type { SatelliteCapabilityRouter } from "./capability-registry";
import type { SatelliteService } from "./service";
import type { SatelliteLivenessCache } from "./liveness-cache";
import type { SatelliteLifecycle } from "./satellite-lifecycle";
import { satelliteImageTag } from "./satellite-image-tag";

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
  /** The version of this server: a new satellite gets the same one. */
  platformInfo: Pick<PlatformInfo, "releaseVersion">;
  /** Describes the capability ids agents advertise (the capability registry). */
  capabilities?: Pick<SatelliteCapabilityRouter, "listAdvertisedCapabilities">;
}) {
  const { service, lifecycle, logger, livenessCache, platformInfo, capabilities } = props;

  const os = implementContract(satelliteContract);

  return os.router({
    listSatellites: os.listSatellites.handler(async () => {
      const satellites = await service.listSatellites();
      return { satellites };
    }),

    listCapabilityDescriptions: os.listCapabilityDescriptions.handler(() => ({
      capabilities: (capabilities?.listAdvertisedCapabilities() ?? []).map(
        ({ id, label, description }) => ({
          id,
          label: resolveText(label),
          description: resolveText(description),
        }),
      ),
    })),

    getSatellite: os.getSatellite.handler(async ({ input }) => {
      const satellite = await service.getSatellite(input.id);
      return satellite ?? null;
    }),

    createSatellite: os.createSatellite.handler(async ({ input }) => {
      const { satellite, plaintextToken } = await lifecycle.createSatellite({
        input,
        caller: "rpc",
      });
      return { satellite, token: plaintextToken, imageTag: satelliteImageTag(platformInfo) };
    }),

    deleteSatellite: os.deleteSatellite.handler(async ({ input }) => {
      await lifecycle.deleteSatellite({ id: input.id, caller: "rpc" });
    }),

    updateSatellite: os.updateSatellite.handler(async ({ input }) => {
      const updated = await lifecycle.updateSatellite({ input, caller: "rpc" });
      if (!updated) {
        throw notFound({ what: "Satellite", id: input.id });
      }
      return updated;
    }),

    rotateSatelliteToken: os.rotateSatelliteToken.handler(async ({ input }) => {
      const result = await service.rotateSatelliteToken(input.id);
      if (!result) {
        throw notFound({ what: "Satellite", id: input.id });
      }
      logger.info(`Satellite token replaced: ${result.satellite.name}`);
      return {
        satellite: result.satellite,
        token: result.plaintextToken,
        imageTag: satelliteImageTag(platformInfo),
      };
    }),

    getOnlineSatelliteIds: os.getOnlineSatelliteIds.handler(async () => {
      const satelliteIds = await livenessCache.getOnlineIds(() =>
        service.getOnlineSatelliteIds(),
      );
      return { satelliteIds };
    }),

    getSatelliteStrategyReadiness: os.getSatelliteStrategyReadiness.handler(
      async ({ input }) => ({
        satellites: await service.getStrategyReadiness(input.satelliteIds),
      }),
    ),
  });
}
