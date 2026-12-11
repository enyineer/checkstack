import type { ProblemEvidence, ProblemKey, ProblemKind } from "@checkstack/problems-common";
import type {
  ProblemKindHandle,
  ProblemKindRegistration,
  ProblemsExtensionPoint,
} from "./extension-point";

/**
 * A kind handle usable before the kind is registered. Kinds are contributed
 * from `init` (the plugin loader refuses `getExtensionPoint` in `register()`),
 * but jobs, workers and closures are often wired in `register()`. Declare the
 * kind there, pass it (or `.handle`) around as a handle, and `registerOn` the extension point in
 * `init`; calls made before that wait for it.
 *
 * ```ts
 * register(env) {
 *   const lag = deferProblemKind(queueLagProblem, { notify: async (context) => { ... } });
 *   env.registerJob({ ..., run: () => lag.handle.report(...) });
 *   env.registerInit({
 *     deps: {},
 *     init: async () => {
 *       lag.registerOn(env.getExtensionPoint(problemsExtensionPoint));
 *     },
 *   });
 * }
 * ```
 */
export function deferProblemKind<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
  kind: ProblemKind<TKey, TEvidence>,
  registration: ProblemKindRegistration<TKey, TEvidence> = {},
) {
  let attach: ((handle: ProblemKindHandle<TKey, TEvidence>) => void) | undefined;
  const ready = new Promise<ProblemKindHandle<TKey, TEvidence>>((resolve) => {
    attach = resolve;
  });
  const handle: ProblemKindHandle<TKey, TEvidence> = {
    report: async (input) => {
      const real = await ready;
      return real.report(input);
    },
    deleteForSubject: async (match) => {
      const real = await ready;
      return real.deleteForSubject(match);
    },
    findActive: async (key) => {
      const real = await ready;
      return real.findActive(key);
    },
  };
  return {
    ...handle,
    /** The handle alone (the deferred object is itself a handle too). */
    handle,
    /** Register the kind (call once, from `init`); returns the real handle. */
    registerOn: (extensionPoint: Pick<ProblemsExtensionPoint, "register">) => {
      const real = extensionPoint.register(kind, registration);
      attach?.(real);
      return real;
    },
  };
}
