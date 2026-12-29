import { isDefinitiveError, isUnreachableError } from "@checkstack/common/host";
import {
  QueryClient,
  type InvalidateOptions,
  type InvalidateQueryFilters,
  type Query,
  type QueryClientConfig,
  type QueryKey,
} from "@tanstack/react-query";
import { backoffMs } from "./backoff";

/**
 * Whether a failed read is asked again at once. A 4xx is final. A server fault
 * gets one more chance, no answer at all gets two; then the page says what is
 * wrong instead of showing its loading state for many seconds.
 */
export function retryRead(failureCount: number, error: unknown): boolean {
  if (isDefinitiveError({ error })) return false;
  return failureCount < (isUnreachableError({ error }) ? 2 : 1);
}

/** The state of a query that decides whether a new observer asks again. */
interface FailedRead {
  state: { errorUpdatedAt: number; errorUpdateCount: number };
}

/**
 * Whether a component that mounts on a read that already FAILED asks again.
 * Only after a wait that doubles with every failure: a page that takes a
 * section away and puts it back while its data fails would otherwise send the
 * same request on every round (Home: 35 requests every 7 seconds, for ever).
 * Until then the component shows the failure and its "Try again".
 */
export function retryReadOnMount({ state }: FailedRead, now = Date.now()): boolean {
  const attempt = Math.max(0, state.errorUpdateCount - 1);
  return now - state.errorUpdatedAt >= backoffMs({ attempt, baseMs: 5000 });
}

/**
 * The defaults of every read and write. `networkMode: "always"`: the browser's
 * idea of being online says nothing about a server in the same network, and a
 * request it holds back would show a loading state for ever instead of "cannot
 * be reached".
 */
function withDefaults({ config }: { config: QueryClientConfig }): QueryClientConfig {
  const { queries, mutations } = config.defaultOptions ?? {};
  return {
    ...config,
    defaultOptions: {
      ...config.defaultOptions,
      queries: {
        networkMode: "always",
        retry: retryRead,
        retryDelay: (attempt) => backoffMs({ attempt, baseMs: 1000 }),
        retryOnMount: (query) => retryReadOnMount(query),
        ...queries,
      },
      mutations: { networkMode: "always", retry: false, ...mutations },
    },
  };
}

/**
 * The app's query client. It sets the one retry policy of the platform (see
 * {@link retryRead} and {@link retryReadOnMount}), and an invalidation is never
 * lost to a first load.
 *
 * TanStack refetches an invalidated query, unless that query is fetching and
 * has no data yet: then it keeps the running fetch, and the answer counts as
 * fresh. That answer may be OLDER than the change that caused the
 * invalidation. Create a team while the list of teams is still loading, and
 * the list stays without it until the page is reloaded. This client lets the
 * first answer in, so the page is not kept waiting, and then invalidates that
 * query once more.
 *
 * `cancelRefetch: false` works the same way for a query that has data: the
 * running fetch finishes and its answer is shown, then the query is asked once
 * more. Without that, changes that arrive faster than a slow read answers would
 * cancel it every time, and the page would never update.
 */
export class AppQueryClient extends QueryClient {
  /** Running fetches that will be followed by another, so a burst causes one refetch. */
  readonly #followUps = new WeakMap<Query, Promise<void>>();

  constructor(config: QueryClientConfig = {}) {
    super(withDefaults({ config }));
  }

  override invalidateQueries<TTaggedQueryKey extends QueryKey = QueryKey>(
    filters?: InvalidateQueryFilters<TTaggedQueryKey>,
    options?: InvalidateOptions,
  ): Promise<void> {
    const kept = this.getQueryCache()
      .findAll(filters)
      .filter(
        (query) =>
          query.state.fetchStatus !== "idle" &&
          (query.state.data === undefined || options?.cancelRefetch === false),
      );
    const invalidated = super.invalidateQueries(filters, options);
    if (kept.length === 0) return invalidated;
    return Promise.all([
      invalidated,
      ...kept.map((query) =>
        this.#invalidateAfterFetch({ query, refetchType: filters?.refetchType }),
      ),
    ]).then(() => {});
  }

  #invalidateAfterFetch({
    query,
    refetchType,
  }: {
    query: Query;
    refetchType: InvalidateQueryFilters["refetchType"];
  }): Promise<void> {
    const planned = this.#followUps.get(query);
    if (planned) return planned;
    const again = () => {
      this.#followUps.delete(query);
      return super.invalidateQueries(
        { queryKey: query.queryKey, exact: true, refetchType },
        // A fetch that already replaced the awaited one is newer than the change.
        { cancelRefetch: false },
      );
    };
    const followUp = Promise.resolve(query.promise).then(again, () => {
      if (query.state.data !== undefined) return again();
      // The first load failed: there is no old answer, and a retry asks anew.
      this.#followUps.delete(query);
    });
    this.#followUps.set(query, followUp);
    return followUp;
  }
}
