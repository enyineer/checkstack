import { isUnreachableError } from "@checkstack/common/host";
import { backoffMs } from "@checkstack/frontend-api";
import type { AppQueryClient } from "@checkstack/frontend-api/host";

type CachedQuery = ReturnType<ReturnType<AppQueryClient["getQueryCache"]>["getAll"]>[number];

/** The first wait before asking whether the server is back; it doubles. */
const FIRST_WAIT_MS = 5000;

/** A read on screen that failed because nobody could answer it. */
function isWaitingForServer(query: CachedQuery): boolean {
  return (
    query.state.status === "error" &&
    query.state.fetchStatus === "idle" &&
    query.isActive() &&
    isUnreachableError({ error: query.state.error })
  );
}

/**
 * Brings the page back by itself after the server was away. While a read on
 * screen has failed for want of an answer, ONE small request asks from time to
 * time whether the server is there again (5, 10, 20 ... 60 seconds apart), and
 * only then the failed reads run again. A read that failed for another reason
 * (a fault, a refusal) is left to its "Try again".
 *
 * Returns the function that stops it.
 */
export function startConnectionRecovery({
  queryClient,
  probe,
}: {
  queryClient: AppQueryClient;
  /** Whether the server answers. Must not throw. */
  probe: () => Promise<boolean>;
}): () => void {
  const cache = queryClient.getQueryCache();
  const waiting = () => cache.getAll().filter((query) => isWaitingForServer(query));
  let attempt = 0;
  let stopped = false;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    if (stopped || running || timer !== undefined) return;
    timer = setTimeout(() => void run(), backoffMs({ attempt, baseMs: FIRST_WAIT_MS }));
  };

  const run = async () => {
    clearTimeout(timer);
    timer = undefined;
    if (stopped || running) return;
    if (waiting().length === 0) {
      attempt = 0;
      return;
    }
    running = true;
    attempt += 1;
    if (await probe()) {
      await Promise.allSettled(waiting().map((query) => query.fetch()));
    }
    running = false;
    if (waiting().length === 0) attempt = 0;
    else schedule();
  };

  const unsubscribe = cache.subscribe((event) => {
    const mayWait =
      (event.type === "updated" && event.action.type === "error") ||
      event.type === "observerAdded";
    if (mayWait && isWaitingForServer(event.query)) schedule();
  });
  const onOnline = () => void run();
  globalThis.addEventListener?.("online", onOnline);

  return () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
    globalThis.removeEventListener?.("online", onOnline);
  };
}

/** Ask the server for its public runtime config: the smallest answer it has. */
export async function probeServer({ baseUrl }: { baseUrl: string }): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl}/api/config`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
