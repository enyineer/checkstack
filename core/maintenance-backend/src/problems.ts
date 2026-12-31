import type { Logger } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import type { ProblemMuteHandle, ProblemMuteSourceExtensionPoint } from "@checkstack/problems-backend-api";
import { MAINTENANCE_UPDATED, maintenanceResource } from "@checkstack/maintenance-common";
import type { MaintenanceService } from "./service";

/**
 * The `maintenance.window` MUTE SOURCE of the problems platform: an
 * in-progress maintenance window with "Hold back alerts" silences
 * problems of its systems that OPEN during the window, for their whole life.
 * Problems announced before the window keep their "recovered". When the
 * window changes (completed, closed early, suppression off, a system removed,
 * deleted) the mute is asked again; a problem it no longer covers sends one
 * "still open".
 */
export function wireMaintenanceProblems({
  muteSources,
  service,
}: {
  muteSources: ProblemMuteSourceExtensionPoint;
  service: Pick<MaintenanceService, "findSuppressingMaintenance">;
}): ProblemMuteHandle {
  return muteSources.register({
      id: "window",
      noun: "maintenance window",
      gate: {
        by: "resource",
        resourceType: maintenanceResource.type,
        rule: maintenanceResource.rules.read,
      },
      mutedFor: async ({ systemId }) => {
        // Maintenance is per system: problems without a system are never muted by it.
        if (!systemId) return null;
        const window = await service.findSuppressingMaintenance(systemId);
        return window ? { id: window.id, label: window.title } : null;
      },
    });
}

/**
 * Every MAINTENANCE_UPDATED broadcast (router writes, the scheduled start and
 * complete transitions, automation writes) is sent after the write committed:
 * re-ask the window's mute then. A failure here never fails the write; the
 * problems sweep re-asks every muted problem anyway.
 */
export function withMuteEnded({
  signalService,
  mute,
  logger,
}: {
  signalService: SignalService;
  mute: Pick<ProblemMuteHandle, "ended">;
  logger: Pick<Logger, "warn">;
}): SignalService {
  return {
    broadcast: async ({ signal, payload }) => {
      await signalService.broadcast({ signal, payload });
      if (signal.id !== MAINTENANCE_UPDATED.id) return;
      const parsed = MAINTENANCE_UPDATED.payloadSchema.safeParse(payload);
      if (!parsed.success) return;
      try {
        await mute.ended({ muteId: parsed.data.maintenanceId });
      } catch (error) {
        logger.warn(
          `Failed to re-check silenced problems after maintenance ${parsed.data.maintenanceId} changed:`,
          error,
        );
      }
    },
    sendToUser: ({ signal, userId, payload }) =>
      signalService.sendToUser({ signal, userId, payload }),
    sendToUsers: ({ signal, userIds, payload }) =>
      signalService.sendToUsers({ signal, userIds, payload }),
    sendToAuthorizedUsers: (args) => signalService.sendToAuthorizedUsers(args),
  };
}
