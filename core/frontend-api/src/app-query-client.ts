import {
  QueryClient,
  type InvalidateOptions,
  type InvalidateQueryFilters,
  type Query,
  type QueryKey,
} from "@tanstack/react-query";

/**
 * The app's query client: an invalidation is never lost to a first load.
 *
 * TanStack refetches an invalidated query, unless that query is fetching and
 * has no data yet: then it keeps the running fetch, and the answer counts as
 * fresh. That answer may be OLDER than the change that caused the
 * invalidation. Create a team while the list of teams is still loading, and
 * the list stays without it until the page is reloaded. This client lets the
 * first answer in, so the page is not kept waiting, and then invalidates that
 * query once more.
 */
export class AppQueryClient extends QueryClient {
  /** First loads that will be invalidated again, so a burst causes one refetch. */
  readonly #followUps = new WeakMap<Query, Promise<void>>();

  override invalidateQueries<TTaggedQueryKey extends QueryKey = QueryKey>(
    filters?: InvalidateQueryFilters<TTaggedQueryKey>,
    options?: InvalidateOptions,
  ): Promise<void> {
    const firstLoads = this.getQueryCache()
      .findAll(filters)
      .filter(
        (query) => query.state.fetchStatus !== "idle" && query.state.data === undefined,
      );
    const invalidated = super.invalidateQueries(filters, options);
    if (firstLoads.length === 0) return invalidated;
    return Promise.all([
      invalidated,
      ...firstLoads.map((query) =>
        this.#invalidateAfterFirstLoad({ query, refetchType: filters?.refetchType }),
      ),
    ]).then(() => {});
  }

  #invalidateAfterFirstLoad({
    query,
    refetchType,
  }: {
    query: Query;
    refetchType: InvalidateQueryFilters["refetchType"];
  }): Promise<void> {
    const planned = this.#followUps.get(query);
    if (planned) return planned;
    const followUp = Promise.resolve(query.promise).then(
      () => {
        this.#followUps.delete(query);
        return super.invalidateQueries({
          queryKey: query.queryKey,
          exact: true,
          refetchType,
        });
      },
      // The load failed: there is no old answer, and a retry asks anew.
      () => {
        this.#followUps.delete(query);
      },
    );
    this.#followUps.set(query, followUp);
    return followUp;
  }
}
