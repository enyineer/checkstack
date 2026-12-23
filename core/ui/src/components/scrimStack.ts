import { useSyncExternalStore } from "react";

/** What an open overlay paints. */
export type ScrimVeil = "base" | "stacked" | "none";

/**
 * Which open modals veil what is below them.
 *
 * Every Dialog and Sheet renders its own overlay. The OLDEST open one veils the
 * page. When another opens on top (a confirm over an editor), the NEWEST one
 * lays a second, lighter veil over the modals below it, so the lower box steps
 * back instead of running into the upper one. Overlays in between stay clear,
 * so the screen never carries more than two veils however deep the stack gets.
 * A clear overlay still blocks pointer events for its own modal.
 *
 * Overlays unmount synchronously on close (no exit animation, see
 * `overlayAnimation.ts`), so when the bottom modal closes the next one up
 * takes over its veil at once.
 */
export interface ScrimStack {
  /** Registers an overlay; returns the function that removes it. */
  register(id: string): () => void;
  /** The veil overlay `id` paints: `base` for the oldest, `stacked` for the newest above it. */
  veilOf(id: string): ScrimVeil;
  /** True while any Dialog or Sheet is open. */
  hasOpen(): boolean;
  subscribe(listener: () => void): () => void;
  /** Changes on every register/unregister, for `useSyncExternalStore`. */
  version(): number;
}

export function createScrimStack(): ScrimStack {
  const order: string[] = [];
  const listeners = new Set<() => void>();
  let revision = 0;
  const emit = () => {
    revision += 1;
    for (const listener of listeners) listener();
  };
  return {
    register(id) {
      order.push(id);
      emit();
      return () => {
        const index = order.indexOf(id);
        if (index !== -1) order.splice(index, 1);
        emit();
      };
    },
    veilOf(id) {
      if (order[0] === id) return "base";
      return order.at(-1) === id ? "stacked" : "none";
    },
    hasOpen: () => order.length > 0,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    version: () => revision,
  };
}

/** The app-wide stack every Dialog and Sheet overlay registers with. */
export const scrimStack = createScrimStack();

/**
 * True while any modal Dialog or Sheet is open. Floating, non-modal surfaces
 * (the "New for you" prompt, the welcome card) use it to step aside so they
 * never sit bright above a modal's backdrop or compete with a first-run modal.
 */
export function useAnyModalOpen(): boolean {
  return useSyncExternalStore(
    scrimStack.subscribe,
    scrimStack.hasOpen,
    scrimStack.hasOpen,
  );
}
