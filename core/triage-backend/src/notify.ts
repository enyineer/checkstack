import type { Signal, SignalService } from "@checkstack/signal-common";
import type { TriageChangeNotifier } from "./extension-points";

/**
 * Wrap a domain plugin's {@link SignalService} so that broadcasting any of
 * `signals` (the domain's own "my problem state changed" signals, e.g.
 * `INCIDENT_UPDATED`) also notifies triage. This lets a contributor wire its
 * change points in ONE place instead of at every emission site.
 *
 * Only `broadcast` is watched: the per-user sends are personal notifications,
 * not problem-state changes.
 */
export function withTriageNotify({
  signalService,
  signals,
  notifier,
}: {
  signalService: SignalService;
  signals: ReadonlyArray<Signal<unknown>> | ReadonlyArray<{ id: string }>;
  notifier: TriageChangeNotifier;
}): SignalService {
  const watched = new Set(signals.map((s) => s.id));
  return {
    broadcast: async (signal, payload) => {
      await signalService.broadcast(signal, payload);
      if (watched.has(signal.id)) notifier.notify();
    },
    sendToUser: (signal, userId, payload) =>
      signalService.sendToUser(signal, userId, payload),
    sendToUsers: (signal, userIds, payload) =>
      signalService.sendToUsers(signal, userIds, payload),
    sendToAuthorizedUsers: (signal, userIds, payload, meta, rule) =>
      signalService.sendToAuthorizedUsers(signal, userIds, payload, meta, rule),
  };
}
