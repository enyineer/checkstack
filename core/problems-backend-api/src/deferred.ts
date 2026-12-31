import type { Logger } from "@checkstack/common";
import type {
  ProblemEvidence,
  ProblemKey,
  ProblemKind,
} from "@checkstack/problems-common";
import type {
  ProblemKindExtensionPoint,
  ProblemKindHandle,
  ProblemKindRegistration,
} from "./extension-points";

/** Bounds for calls made before `registerOn`. */
export interface DeferredProblemKindLimits {
  /** Calls that may wait for registration at once; more are rejected. Default 100. */
  maxPending?: number;
  /** How long one call waits for registration before it is rejected. Default 5 minutes. */
  waitMs?: number;
}

const DEFAULT_MAX_PENDING = 100;
const DEFAULT_WAIT_MS = 5 * 60_000;

/**
 * A kind handle usable before the kind is registered. Kinds are contributed
 * from `init` (the plugin loader refuses `getExtensionPoint` in `register()`),
 * but jobs, workers and closures are often wired in `register()`. Declare the
 * kind there, pass it (or `.handle`) around as a handle, and `registerOn` the
 * extension point in `init`; calls made before that wait for it.
 *
 * A call before `init` is a wiring smell (a report the platform cannot yet
 * store), so waiting is bounded: at most `maxPending` calls wait at once (more
 * are rejected), each for at most `waitMs` (then it is rejected, e.g. when
 * `registerOn` is never called), and `registerOn` logs how many calls waited
 * and how many were rejected.
 *
 * ```ts
 * // in `register(env)`:
 * const lag = deferProblemKind({ kind: queueLagProblem });
 * env.registerJob({
 *   id: "check-lag",
 *   label: "Check the queue lag",
 *   intervalSeconds: 60,
 *   run: async () => {
 *     await lag.handle.deleteForSubject({ scope: "platform" });
 *   },
 * });
 * env.registerInit({
 *   deps: { logger: coreServices.logger },
 *   init: async ({ logger }) => {
 *     lag.registerOn({ extensionPoint: env.getExtensionPoint(problemKindExtensionPoint), logger });
 *   },
 * });
 * ```
 */
export function deferProblemKind<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
>({
  kind,
  notify,
  limits = {},
}: {
  kind: ProblemKind<TKey, TEvidence>;
  limits?: DeferredProblemKindLimits;
} & ProblemKindRegistration<TKey, TEvidence>) {
  const maxPending = limits.maxPending ?? DEFAULT_MAX_PENDING;
  const waitMs = limits.waitMs ?? DEFAULT_WAIT_MS;
  let real: ProblemKindHandle<TKey, TEvidence> | undefined;
  let pending = 0;
  let rejected = 0;
  const waiters = new Set<
    (handle: ProblemKindHandle<TKey, TEvidence>) => void
  >();

  const resolveHandle = (): Promise<ProblemKindHandle<TKey, TEvidence>> => {
    if (real) return Promise.resolve(real);
    if (pending >= maxPending) {
      rejected++;
      return Promise.reject(
        new Error(
          `Problem kind ${kind.id} is not registered yet and ${maxPending} calls already wait for it; ` +
            "this call is rejected. Register the kind with registerOn() at the start of init.",
        ),
      );
    }
    pending++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(onReady);
        pending--;
        rejected++;
        reject(
          new Error(
            `Problem kind ${kind.id} was not registered within ${waitMs} ms; ` +
              "call registerOn() at the start of init.",
          ),
        );
      }, waitMs);
      timer.unref?.();
      const onReady = (handle: ProblemKindHandle<TKey, TEvidence>) => {
        clearTimeout(timer);
        pending--;
        resolve(handle);
      };
      waiters.add(onReady);
    });
  };

  const handle: ProblemKindHandle<TKey, TEvidence> = {
    report: async (input) => {
      const ready = await resolveHandle();
      return ready.report(input);
    },
    deleteForSubject: async (match) => {
      const ready = await resolveHandle();
      return ready.deleteForSubject(match);
    },
    listActiveKeys: async () => {
      const ready = await resolveHandle();
      return ready.listActiveKeys();
    },
    closeActive: async (args) => {
      const ready = await resolveHandle();
      return ready.closeActive(args);
    },
    findActive: async (key) => {
      const ready = await resolveHandle();
      return ready.findActive(key);
    },
    findActiveMany: async (keys) => {
      const ready = await resolveHandle();
      return ready.findActiveMany(keys);
    },
    findActiveEvidence: async (key) => {
      const ready = await resolveHandle();
      return ready.findActiveEvidence(key);
    },
    correctWording: async (args) => {
      const ready = await resolveHandle();
      return ready.correctWording(args);
    },
    // Pure (needs no registration): computed from the kind itself.
    dedupeKeyOf: ({ key }) => kind.dedupeKey(kind.key.validate(key)),
  };
  return {
    ...handle,
    /** The handle alone (the deferred object is itself a handle too). */
    handle,
    /**
     * Register the kind (call once, from `init`); returns the real handle and
     * releases the calls that waited. Logs the calls made before it.
     */
    registerOn: ({
      extensionPoint,
      logger,
    }: {
      extensionPoint: ProblemKindExtensionPoint;
      logger: Pick<Logger, "warn" | "error">;
    }) => {
      if (real)
        throw new Error(`Problem kind ${kind.id} is already registered`);
      real = extensionPoint.register({ kind, ...(notify ? { notify } : {}) });
      const registered = real;
      const released = waiters.size;
      for (const onReady of waiters) onReady(registered);
      waiters.clear();
      if (rejected > 0) {
        logger.error(
          `Problem kind ${kind.id}: ${rejected} call(s) made before init were rejected ` +
            `(more than ${maxPending} waiting, or waiting longer than ${waitMs} ms); those reports are lost.`,
        );
      }
      if (released > 0) {
        logger.warn(
          `Problem kind ${kind.id}: ${released} call(s) were made before init and waited for registration.`,
        );
      }
      return registered;
    },
  };
}
