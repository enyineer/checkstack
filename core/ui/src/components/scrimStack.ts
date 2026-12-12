import { useSyncExternalStore } from "react";

/**
 * Which open modal paints the backdrop.
 *
 * Every Dialog and Sheet renders its own overlay. When one opens on top of
 * another (a confirm over an editor, the Add step dialog over a sheet), each
 * overlay used to tint the page again, so the screen got darker with every
 * layer. Now only the OLDEST open overlay is tinted; the ones above it stay
 * transparent (they still block pointer events for their own modal).
 *
 * Overlays unmount synchronously on close (no exit animation, see
 * `overlayAnimation.ts`), so when the bottom modal closes the next one up
 * takes the tint at once.
 */
export interface ScrimStack {
  /** Registers an overlay; returns the function that removes it. */
  register(id: string): () => void;
  /** True when `id` is the oldest registered overlay. */
  isTinted(id: string): boolean;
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
    isTinted: (id) => order[0] === id,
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
