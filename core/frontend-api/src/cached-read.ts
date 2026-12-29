import type { QueryClient } from "@tanstack/react-query";
import type { CachedRead } from "./query-types";

/** The {@link CachedRead} of one query key. */
export function cachedReadOf<TOutput>({
  queryClient,
  queryKey,
}: {
  queryClient: QueryClient;
  queryKey: readonly unknown[];
}): CachedRead<TOutput> {
  return {
    patch: async (update) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<TOutput>(queryKey);
      if (previous === undefined) return () => {};
      queryClient.setQueryData<TOutput>(queryKey, update(previous));
      return () => {
        queryClient.setQueryData<TOutput>(queryKey, previous);
      };
    },
    invalidate: () => queryClient.invalidateQueries({ queryKey }),
  };
}
