import { SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import type { Signal, SignalService } from "@checkstack/signal-common";

/**
 * One domain signal that also means "a system's hub situation changed".
 *
 * For domains with no lifecycle hook to hand the hub (SLOs and anomalies emit
 * a signal from every write path: the router, the engine and the detectors).
 * Wrap the domain's {@link SignalService} once and every existing broadcast
 * also re-announces `catalog.system.situation_changed` for the named systems.
 */
export interface SituationRelay<T = unknown> {
  signal: Signal<T>;
  /** Hub source id the change belongs to, e.g. `"slo"`. */
  sourceId: string;
  /** The systems a payload of `signal` affects. */
  systemIds: (payload: T) => string[];
}

/** Build a typed {@link SituationRelay} (keeps `payload` typed at the call site). */
export function situationRelay<T>(relay: SituationRelay<T>): SituationRelay {
  return relay as unknown as SituationRelay;
}

/**
 * Wrap `signalService` so broadcasting a relayed signal also announces the hub
 * situation change of each affected system. The relay is best effort: a failed
 * follow-up is reported through `onError` and never fails the domain write (the
 * hub reads stay correct without it; the signal only refreshes open pages).
 */
export function withSystemSituationRelay({
  signalService,
  relays,
  onError,
}: {
  signalService: SignalService;
  relays: SituationRelay[];
  onError?: (error: unknown) => void;
}): SignalService {
  const bySignalId = new Map(relays.map((relay) => [relay.signal.id, relay]));
  return {
    ...signalService,
    broadcast: async (signal, payload) => {
      await signalService.broadcast(signal, payload);
      const relay = bySignalId.get(signal.id);
      if (!relay) return;
      const parsed = relay.signal.payloadSchema.safeParse(payload);
      if (!parsed.success) return;
      const systemIds = [...new Set(relay.systemIds(parsed.data))];
      await Promise.all(
        systemIds.map(async (systemId) => {
          try {
            await signalService.broadcast(SYSTEM_SITUATION_CHANGED, {
              systemId,
              sourceId: relay.sourceId,
            });
          } catch (error) {
            onError?.(error);
          }
        }),
      );
    },
    sendToUser: (signal, userId, payload) =>
      signalService.sendToUser(signal, userId, payload),
    sendToUsers: (signal, userIds, payload) =>
      signalService.sendToUsers(signal, userIds, payload),
    sendToAuthorizedUsers: (signal, userIds, payload, meta, rule) =>
      signalService.sendToAuthorizedUsers(signal, userIds, payload, meta, rule),
  };
}
