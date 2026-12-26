import type { EventBus } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type {
  Signal,
  SignalMessage,
  SignalService,
} from "@checkstack/signal-common";
import { SIGNAL_BROADCAST_HOOK, SIGNAL_USER_HOOK } from "./hooks";

/**
 * Interface for the auth client methods needed by SignalService.
 * This is a subset of the AuthApi client to avoid circular dependencies.
 */
interface AuthClientForSignals {
  filterUsersByAccessRule: (input: {
    userIds: string[];
    accessRule: string;
    resourceId?: string;
  }) => Promise<string[]>;
}

/**
 * The resource id a signal is about, computed from its `scope` for the wire
 * envelope. `undefined` for a plugin-wide signal, and when the extractor yields
 * nothing or throws: a bad payload degrades to a plugin-wide refresh, never to
 * a failed send.
 */
export function resolveResourceKey<T>({
  signal,
  payload,
}: {
  signal: Signal<T>;
  payload: T;
}): string | undefined {
  if (!signal.resourceKey) return undefined;
  try {
    const key = signal.resourceKey(payload);
    return typeof key === "string" && key.length > 0 ? key : undefined;
  } catch {
    return undefined;
  }
}

function resourceKeyField<T>({
  signal,
  payload,
}: {
  signal: Signal<T>;
  payload: T;
}): { resourceKey?: string } {
  const resourceKey = resolveResourceKey({ signal, payload });
  return resourceKey === undefined ? {} : { resourceKey };
}

/**
 * SignalService implementation that uses EventBus for multi-instance coordination.
 *
 * When a signal is emitted, it goes through the EventBus (backed by the queue system),
 * ensuring all backend instances receive it and can push to their local WebSocket clients.
 */
/** Most user ids per `auth.filterUsersByAccessRule` call (the procedure's bound). */
const AUTH_FILTER_CHUNK = 1000;

export class SignalServiceImpl implements SignalService {
  private authClient?: AuthClientForSignals;

  constructor(
    private eventBus: Pick<EventBus, "emit">,
    private logger: Logger,
  ) {}

  /**
   * Set the auth client for access-based signal filtering.
   * This should be called after plugins have loaded.
   */
  setAuthClient(client: AuthClientForSignals): void {
    this.authClient = client;
  }

  /**
   * Real-time signals are BEST-EFFORT, by platform contract. They are a UI
   * convenience (a live push so a client refreshes sooner); the authoritative
   * data is already committed to the database by the time a mutation broadcasts.
   * A transient event-bus/queue failure must therefore NEVER turn a successful,
   * committed write into a client-visible error. Every signal-send routes
   * through here so that guarantee holds for ALL callers - including future
   * plugins - without each call site needing its own try/catch (which would
   * inevitably be forgotten and regress). The mirror of `createCachedScope`,
   * which already makes cache invalidation non-throwing the same way.
   *
   * If a send fails, the client simply misses one live nudge and picks up the
   * (already-persisted) state on its next fetch/refetch.
   */
  private async safeSend(
    description: string,
    send: () => Promise<void>,
  ): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.warn(
        `Signal delivery failed (${description}) - the write succeeded; clients will reconcile on next fetch.`,
        { error },
      );
    }
  }

  async broadcast<T>({
    signal,
    payload,
  }: {
    signal: Signal<T>;
    payload: T;
  }): Promise<void> {
    const message: SignalMessage<T> = {
      signalId: signal.id,
      pluginId: signal.pluginId,
      payload,
      timestamp: new Date().toISOString(),
      ...resourceKeyField({ signal, payload }),
      // Lets each pod decide whether its anonymous sockets may receive it.
      ...(signal.accessRule ? { accessRule: signal.accessRule } : {}),
    };

    this.logger.debug(`Broadcasting signal: ${signal.id}`);

    // Emit to EventBus - all backend instances receive and push to their WebSocket clients
    await this.safeSend(`broadcast ${signal.id}`, () =>
      this.eventBus.emit({ hook: SIGNAL_BROADCAST_HOOK, payload: message }),
    );
  }

  async sendToUser<T>({
    signal,
    userId,
    payload,
  }: {
    signal: Signal<T>;
    userId: string;
    payload: T;
  }): Promise<void> {
    const message: SignalMessage<T> = {
      signalId: signal.id,
      pluginId: signal.pluginId,
      payload,
      timestamp: new Date().toISOString(),
      ...resourceKeyField({ signal, payload }),
    };

    this.logger.debug(`Sending signal ${signal.id} to user ${userId}`);

    await this.safeSend(`${signal.id} -> user ${userId}`, () =>
      this.eventBus.emit({
        hook: SIGNAL_USER_HOOK,
        payload: { userId, message },
      }),
    );
  }

  async sendToUsers<T>({
    signal,
    userIds,
    payload,
  }: {
    signal: Signal<T>;
    userIds: string[];
    payload: T;
  }): Promise<void> {
    await Promise.all(
      userIds.map((userId) => this.sendToUser({ signal, userId, payload })),
    );
  }

  async sendToAuthorizedUsers<T>({
    signal,
    userIds,
    payload,
    accessRule,
    resourceId,
  }: {
    signal: Signal<T>;
    userIds: string[];
    payload: T;
    accessRule: { qualifiedId: string };
    resourceId?: string;
  }): Promise<void> {
    if (userIds.length === 0) return;

    if (!this.authClient) {
      this.logger.warn(
        `sendToAuthorizedUsers called but auth client not set. Skipping signal ${signal.id}`,
      );
      return;
    }

    // The rule carries its fully-qualified id.
    const qualifiedAccessRule = accessRule.qualifiedId;

    // Filter users via auth RPC. Best-effort like the send itself: if the auth
    // lookup transiently fails, skip the live nudge rather than fail the caller's
    // already-committed write.
    let authorizedIds: string[];
    try {
      // The auth procedure bounds its id list, so ask in chunks.
      const chunks: string[][] = [];
      for (let index = 0; index < userIds.length; index += AUTH_FILTER_CHUNK) {
        chunks.push(userIds.slice(index, index + AUTH_FILTER_CHUNK));
      }
      const results = await Promise.all(
        chunks.map((chunk) =>
          this.authClient!.filterUsersByAccessRule({
            userIds: chunk,
            accessRule: qualifiedAccessRule,
            ...(resourceId === undefined ? {} : { resourceId }),
          }),
        ),
      );
      authorizedIds = results.flat();
    } catch (error) {
      this.logger.warn(
        `Signal delivery failed (authz filter for ${signal.id}) - the write succeeded; clients will reconcile on next fetch.`,
        { error },
      );
      return;
    }

    if (authorizedIds.length === 0) {
      this.logger.debug(
        `No users authorized for signal ${signal.id} with access ${qualifiedAccessRule}`,
      );
      return;
    }

    this.logger.debug(
      `Sending signal ${signal.id} to ${authorizedIds.length}/${userIds.length} authorized users`,
    );

    await this.sendToUsers({ signal, userIds: authorizedIds, payload });
  }
}
