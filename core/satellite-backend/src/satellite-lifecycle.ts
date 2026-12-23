import {
  SATELLITE_STATUS_CHANGED,
  satelliteContract,
  type SatelliteWithStatus,
} from "@checkstack/satellite-common";
import {
  runDeclaredProcedureEffects,
  type WriteCaller,
} from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import type { SatelliteService } from "./service";

/**
 * The service methods the lifecycle drives. A `Pick` so tests can hand in a
 * fake with exactly these methods.
 */
export type SatelliteLifecycleStore = Pick<
  SatelliteService,
  | "createSatellite"
  | "updateSatelliteMetadata"
  | "deleteSatellite"
  | "getSatellite"
  | "getSatelliteByName"
>;

export interface SatelliteLifecycleDeps {
  service: SatelliteLifecycleStore;
  signalService: Pick<SignalService, "broadcast">;
  logger: Logger;
  /** Removes the deleted satellite's problems (its "Satellite offline" history). */
  removeProblems: (args: { satelliteId: string }) => Promise<void>;
  /**
   * Emits the `satellite.removed` hook (health checks scrub the satellite id
   * from their assignments). Bound once hooks are available
   * (`afterPluginsReady`); see `index.ts`.
   */
  emitRemoved: (payload: { satelliteId: string }) => Promise<void>;
}

export type CreateSatelliteInput = Parameters<
  SatelliteService["createSatellite"]
>[0];
export type UpdateSatelliteInput = Parameters<
  SatelliteService["updateSatelliteMetadata"]
>[0];

/**
 * The ONE write path for satellites. The RPC router and the GitOps `Satellite`
 * kind both call it, so every side effect of a create, update or delete
 * (problem cleanup, the `satellite.removed` hook, status / config signals,
 * follow-resource sync inside the service) happens the same way whoever
 * writes. Only caller-specific concerns (authorization, ORPC error mapping,
 * the GitOps adopt-by-name lookup) stay with the caller.
 *
 * `caller` tells the lifecycle whether the RPC framework already runs the
 * procedure's declared effects (`meta.emits`); for an `"internal"` caller the
 * lifecycle runs the SAME declaration itself.
 */
export function createSatelliteLifecycle(deps: SatelliteLifecycleDeps) {
  const { service, signalService, logger, removeProblems, emitRemoved } = deps;

  const runDeclared = async ({
    caller,
    procedure,
    input,
    output,
  }: {
    caller: WriteCaller;
    procedure: Parameters<typeof runDeclaredProcedureEffects>[0]["procedure"];
    input: unknown;
    output: unknown;
  }): Promise<void> => {
    if (caller === "rpc") return;
    await runDeclaredProcedureEffects({
      procedure,
      input,
      output,
      broadcast: ({ signal, payload }) =>
        signalService.broadcast({ signal, payload }),
      auth: undefined,
      logger,
    });
  };

  return {
    getSatellite: (id: string) => service.getSatellite(id),
    getSatelliteByName: (name: string) => service.getSatelliteByName(name),

    async createSatellite({
      input,
      caller,
    }: {
      input: CreateSatelliteInput;
      caller: WriteCaller;
    }): Promise<{ satellite: SatelliteWithStatus; plaintextToken: string }> {
      const created = await service.createSatellite(input);
      logger.info(
        `Satellite created: ${created.satellite.name} (${created.satellite.region})`,
      );
      await runDeclared({
        caller,
        procedure: satelliteContract.createSatellite,
        input,
        output: { satellite: created.satellite, token: created.plaintextToken },
      });
      return created;
    },

    async updateSatellite({
      input,
      caller,
    }: {
      input: UpdateSatelliteInput;
      caller: WriteCaller;
    }): Promise<SatelliteWithStatus | undefined> {
      const updated = await service.updateSatelliteMetadata(input);
      if (!updated) return undefined;
      logger.info(`Satellite metadata updated: ${updated.name}`);
      await runDeclared({
        caller,
        procedure: satelliteContract.updateSatellite,
        input,
        output: updated,
      });
      return updated;
    },

    /**
     * Delete a satellite and clean up after it. Returns the deleted satellite,
     * or `undefined` when it did not exist (nothing is done then).
     */
    async deleteSatellite({
      id,
      caller,
    }: {
      id: string;
      caller: WriteCaller;
    }): Promise<SatelliteWithStatus | undefined> {
      const satellite = await service.getSatellite(id);
      if (!satellite) return undefined;

      await service.deleteSatellite(id);
      await removeProblems({ satelliteId: id });
      await emitRemoved({ satelliteId: id });

      logger.info(`Satellite deleted: ${satellite.name} (${satellite.region})`);

      // Signal status change (satellite gone)
      await signalService.broadcast({
        signal: SATELLITE_STATUS_CHANGED,
        payload: {
          satelliteId: id,
          status: "offline",
          name: satellite.name,
          region: satellite.region,
        },
      });
      await runDeclared({
        caller,
        procedure: satelliteContract.deleteSatellite,
        input: { id },
        output: undefined,
      });
      return satellite;
    },
  };
}

export type SatelliteLifecycle = ReturnType<typeof createSatelliteLifecycle>;
