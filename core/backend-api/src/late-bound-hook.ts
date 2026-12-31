/**
 * A hook a plugin installs once in `init` and calls from code constructed in
 * many places (services built by the router, GitOps, automation actions, ...),
 * so the callback does not have to be threaded through every constructor.
 *
 * The hook holds no state of its own beyond the installed callback (which only
 * references shared registries), so every pod behaves identically. A failing
 * callback never fails the caller: `notify` swallows its error, because a hook
 * is a side announcement (cache invalidation, a follow-up cleanup) that must
 * not undo the committed write that triggered it.
 */
export interface LateBoundHook<TArgs> {
  /** Install (or clear, with `undefined`) the callback. */
  set: (next: ((args: TArgs) => Promise<void>) | undefined) => void;
  /** Run the installed callback, if any. Never throws. */
  notify: (args: TArgs) => Promise<void>;
}

export function createLateBoundHook<TArgs = void>(): LateBoundHook<TArgs> {
  let hook: ((args: TArgs) => Promise<void>) | undefined;
  return {
    set: (next) => {
      hook = next;
    },
    notify: async (args) => {
      try {
        await hook?.(args);
      } catch {
        // A side announcement never fails the write that triggered it.
      }
    },
  };
}
