/**
 * Mock EventBus for testing plugin lifecycle and hook emissions.
 * Tracks all emitted events and allows triggering broadcasts for multi-instance simulation.
 */
import type {
  EventBus,
  HookEventMeta,
  HookSubscribeOptions,
} from "@checkstack/backend-api";
import type { Hook } from "@checkstack/common";

export interface MockEventBusOptions {
  /** If true, auto-resolves all subscriptions */
  autoResolve?: boolean;
}

export interface EmittedEvent {
  hook: string;
  payload: unknown;
}

type MockListener = (payload: unknown, meta?: HookEventMeta) => Promise<void>;

/** The plugin-facing {@link EventBus} plus recording and test helpers. */
export interface MockEventBus extends EventBus {
  // Test helpers
  _emittedEvents: EmittedEvent[];
  _localEmittedEvents: EmittedEvent[];
  _triggerBroadcast: (args: {
    hook: { id: string };
    payload: unknown;
  }) => Promise<void>;
  _clear: () => void;
}

export function createMockEventBus(
  _options?: MockEventBusOptions
): MockEventBus {
  const subscriptions = new Map<string, MockListener[]>();
  const localSubscriptions = new Map<string, MockListener[]>();
  const emittedEvents: EmittedEvent[] = [];
  const localEmittedEvents: EmittedEvent[] = [];

  const deliver = async ({
    hook,
    payload,
    local = false,
  }: {
    hook: { id: string };
    payload: unknown;
    local?: boolean;
  }) => {
    const listeners =
      (local ? localSubscriptions : subscriptions).get(hook.id) || [];
    await Promise.all(listeners.map((l) => l(payload)));
  };

  return {
    emit: async <T>({
      hook,
      payload,
    }: {
      hook: Hook<T>;
      payload: T;
      meta?: HookEventMeta;
    }) => {
      emittedEvents.push({ hook: hook.id, payload });
      await deliver({ hook, payload });
    },

    emitLocal: async <T>({
      hook,
      payload,
    }: {
      hook: Hook<T>;
      payload: T;
      meta?: HookEventMeta;
    }) => {
      localEmittedEvents.push({ hook: hook.id, payload });
      await deliver({ hook, payload, local: true });
    },

    subscribe: async <T>({
      hook,
      listener,
      options,
    }: {
      hook: Hook<T>;
      listener: (payload: T, meta?: HookEventMeta) => Promise<void>;
      options: HookSubscribeOptions;
    }) => {
      const erased = listener as MockListener;
      const registry =
        options.mode === "instance-local" ? localSubscriptions : subscriptions;
      const listeners = registry.get(hook.id) || [];
      listeners.push(erased);
      registry.set(hook.id, listeners);
      return async () => {
        const idx = listeners.indexOf(erased);
        if (idx !== -1) listeners.splice(idx, 1);
      };
    },

    // Test helpers
    _emittedEvents: emittedEvents,
    _localEmittedEvents: localEmittedEvents,

    _triggerBroadcast: deliver,

    _clear: () => {
      emittedEvents.length = 0;
      localEmittedEvents.length = 0;
      subscriptions.clear();
      localSubscriptions.clear();
    },
  };
}
