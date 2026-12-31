import { describe, expect, it } from "bun:test";
import { AppQueryClient } from "@checkstack/frontend-api/host";
import { signalScopeMeta } from "@checkstack/signal-common/host";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createInvalidationCoalescer, globalTimerScheduler } from "./invalidation-coalescer";
import {
  invalidateTarget,
  invalidationBucketKey,
  pluginIdsInCache,
  queryMatchesResource,
  resolveEnvelopeResourceId,
  type QueryScopeView,
} from "./signal-invalidation";

/** A query hash as TanStack serializes an oRPC key `[path, { input, type }]`. */
function hashFor(input: Record<string, unknown>): string {
  return JSON.stringify([["logstream", "getStream"], { input, type: "query" }]);
}

// Realistic UUID-shaped ids (the production case).
const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

describe("resolveEnvelopeResourceId", () => {
  it("uses the resourceKey the backend put in the envelope", () => {
    expect(resolveEnvelopeResourceId({ resourceKey: ID_A })).toBe(ID_A);
  });

  it("is plugin-wide (undefined) when the envelope carries none", () => {
    expect(resolveEnvelopeResourceId({ resourceKey: undefined })).toBeUndefined();
    expect(resolveEnvelopeResourceId({ resourceKey: "" })).toBeUndefined();
  });
});

describe("invalidationBucketKey", () => {
  it("keys plugin-wide jobs on pluginId alone", () => {
    expect(invalidationBucketKey({ pluginId: "logstream" })).toBe("logstream");
  });

  it("gives each resource of a plugin its own bucket, distinct from plugin-wide", () => {
    const a = invalidationBucketKey({ pluginId: "logstream", resourceId: "a" });
    const b = invalidationBucketKey({ pluginId: "logstream", resourceId: "b" });
    const wide = invalidationBucketKey({ pluginId: "logstream" });
    expect(new Set([a, b, wide]).size).toBe(3);
  });
});

describe("queryMatchesResource", () => {
  it("invalidates a query whose key contains the resource id", () => {
    const query: QueryScopeView = { queryHash: hashFor({ streamId: ID_A }) };
    expect(queryMatchesResource({ query, resourceId: ID_A })).toBe(true);
  });

  it("spares a query bound to a different resource", () => {
    const query: QueryScopeView = { queryHash: hashFor({ streamId: ID_B }) };
    expect(queryMatchesResource({ query, resourceId: ID_A })).toBe(false);
  });

  it("infers a list query: no resource in its input, so any resource's signal refreshes it", () => {
    const query: QueryScopeView = {
      queryHash: JSON.stringify([["logstream", "listStreams"], { type: "query" }]),
    };
    expect(queryMatchesResource({ query, resourceId: ID_A })).toBe(true);
  });

  it("infers a list query that carries only filters (no ids)", () => {
    const query: QueryScopeView = {
      queryHash: hashFor({ search: "api", limit: 20 }),
    };
    expect(queryMatchesResource({ query, resourceId: ID_A })).toBe(true);
  });

  it("refreshes a meta opt-in query even when its input names another resource", () => {
    const query: QueryScopeView = {
      queryHash: hashFor({ systemId: ID_B }),
      meta: { ...signalScopeMeta },
    };
    expect(queryMatchesResource({ query, resourceId: ID_A })).toBe(true);
  });

  it("ignores an unrelated meta value", () => {
    const query: QueryScopeView = {
      queryHash: hashFor({ streamId: ID_B }),
      meta: { signalScope: "something-else" },
    };
    expect(queryMatchesResource({ query, resourceId: ID_A })).toBe(false);
  });
});

/**
 * The end-to-end decision for one received message: with the backend's
 * `resourceKey` in the envelope the frontend needs no registry of signals, so
 * a plugin that never listed the signal is scoped all the same.
 */
describe("selecting invalidated queries from the envelope alone", () => {
  const queries: Array<{ name: string; view: QueryScopeView }> = [
    { name: "detail-a", view: { queryHash: hashFor({ streamId: ID_A }) } },
    { name: "detail-b", view: { queryHash: hashFor({ streamId: ID_B }) } },
    {
      name: "list",
      view: {
        queryHash: JSON.stringify([["logstream", "listStreams"], { type: "query" }]),
      },
    },
  ];

  function selectFor(resourceKey: string | undefined): string[] {
    const resourceId = resolveEnvelopeResourceId({ resourceKey });
    if (resourceId === undefined) return queries.map((q) => q.name);
    return queries
      .filter((q) => queryMatchesResource({ query: q.view, resourceId }))
      .map((q) => q.name);
  }

  it("scopes to the resource in the envelope: its detail and the lists", () => {
    expect(selectFor(ID_A).sort()).toEqual(["detail-a", "list"]);
    expect(selectFor(ID_B).sort()).toEqual(["detail-b", "list"]);
  });

  it("refreshes the whole plugin only when the signal chose scope 'plugin' (no resourceKey)", () => {
    expect(selectFor(undefined).sort()).toEqual(["detail-a", "detail-b", "list"]);
  });
});

describe("pluginIdsInCache", () => {
  it("names each plugin with data once and skips queries of no plugin", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData([["incident", "list"], { type: "query" }], []);
    queryClient.setQueryData([["incident", "get"], { type: "query" }], {});
    queryClient.setQueryData([["slo", "list"], { type: "query" }], []);
    queryClient.setQueryData(["session"], {});
    expect(pluginIdsInCache({ queryClient })).toEqual(["incident", "slo"]);
  });
});

describe("invalidateTarget", () => {
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  // The times of the app divided by ten; `gapMs` is the time between signals.
  for (const [what, gapMs] of [
    ["never pause", 10],
    ["pause just long enough for the window", 60],
  ] as const) {
    it(`updates a read slower than the longest wait while signals ${what}`, async () => {
      const queryClient = new AppQueryClient();
      let serverState = 0;
      let running = 0;
      let mostAtOnce = 0;
      let requests = 0;
      const observer = new QueryObserver(queryClient, {
        queryKey: [["healthcheck", "getStatus"]],
        queryFn: async () => {
          requests += 1;
          running += 1;
          mostAtOnce = Math.max(mostAtOnce, running);
          const answer = serverState;
          await sleep(250);
          running -= 1;
          return answer;
        },
      });
      const seen = new Set<number>();
      const stop = observer.subscribe(({ data }) => {
        if (data !== undefined) seen.add(data);
      });
      const coalescer = createInvalidationCoalescer({
        windowMs: 30,
        maxWaitMs: 200,
        scheduler: globalTimerScheduler,
        keyOf: invalidationBucketKey,
        flush: ({ job }) => void invalidateTarget({ queryClient, target: job }),
      });
      try {
        await sleep(300);
        seen.clear();
        const until = Date.now() + 1500;
        while (Date.now() < until) {
          serverState += 1;
          coalescer.schedule({ job: { pluginId: "healthcheck" } });
          await sleep(gapMs);
        }
        expect(seen.size).toBeGreaterThanOrEqual(2);
        expect(mostAtOnce).toBe(1);

        // The stream stopped: the page ends on the last state, then is quiet.
        await sleep(1500);
        expect(observer.getCurrentResult().data).toBe(serverState);
        const settled = requests;
        await sleep(400);
        expect(requests).toBe(settled);
      } finally {
        coalescer.dispose();
        stop();
      }
    });
  }

  it("refreshes only the queries of the resource it names", async () => {
    const queryClient = new AppQueryClient();
    const keyOf = (id: string) => [["logstream", "getStream"], { input: { id } }];
    for (const id of [ID_A, ID_B]) queryClient.setQueryData(keyOf(id), "x");
    const invalidated = () =>
      [ID_A, ID_B].map((id) => queryClient.getQueryState(keyOf(id))?.isInvalidated);
    await invalidateTarget({ queryClient, target: { pluginId: "logstream", resourceId: ID_A } });
    expect(invalidated()).toEqual([true, false]);
    await invalidateTarget({ queryClient, target: { pluginId: "logstream" } });
    expect(invalidated()).toEqual([true, true]);
  });
});
