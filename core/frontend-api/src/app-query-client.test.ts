import { afterEach, describe, expect, it } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  AppQueryClient,
  retryRead,
  retryReadOnMount,
} from "./app-query-client";
import { backoffMs } from "./backoff";

const KEY = [["auth", "getTeams"]];

/** A list read whose answers the test releases by hand, oldest first. */
function setup(client: QueryClient) {
  const pending: { resolve: (teams: string[]) => void; reject: (error: Error) => void }[] = [];
  let requests = 0;
  const observer = new QueryObserver<string[]>(client, {
    queryKey: KEY,
    queryFn: () => {
      requests += 1;
      return new Promise<string[]>((resolve, reject) => {
        pending.push({ resolve, reject });
      });
    },
    staleTime: 30_000,
    retry: false,
  });
  const stop = observer.subscribe(() => {});
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
  return {
    observer,
    stop,
    requests: () => requests,
    answer: async (teams: string[]) => {
      pending.shift()?.resolve(teams);
      await settle();
    },
    fail: async () => {
      pending.shift()?.reject(new Error("offline"));
      await settle();
    },
  };
}

const failed = (status: number) => Object.assign(new Error("x"), { status });

describe("the retry policy", () => {
  it("never repeats a 4xx, a server fault once, no answer twice", () => {
    const tries = (error: unknown) => {
      let count = 0;
      while (retryRead(count, error)) count += 1;
      return count;
    };
    expect([400, 401, 403, 404, 409].map((status) => tries(failed(status)))).toEqual([0, 0, 0, 0, 0]);
    expect(tries(failed(500))).toBe(1);
    expect(tries(new Error("unknown"))).toBe(1);
    expect(tries(failed(503))).toBe(2);
    expect(tries(new TypeError("Failed to fetch"))).toBe(2);
  });

  it("doubles the wait up to a minute", () => {
    expect([0, 1, 2, 3, 4, 50].map((attempt) => backoffMs({ attempt, baseMs: 5000 }))).toEqual([
      5000, 10_000, 20_000, 40_000, 60_000, 60_000,
    ]);
  });

  it("a component that mounts on a failed read waits longer after every failure", () => {
    const at = ({ failures, after }: { failures: number; after: number }) =>
      retryReadOnMount({ state: { errorUpdatedAt: 1000, errorUpdateCount: failures } }, 1000 + after);
    expect(at({ failures: 1, after: 4999 })).toBe(false);
    expect(at({ failures: 1, after: 5000 })).toBe(true);
    expect(at({ failures: 3, after: 19_999 })).toBe(false);
    expect(at({ failures: 3, after: 20_000 })).toBe(true);
  });

  // Home takes a section out while its read fails and puts it back: every
  // round sent the request again, about 35 requests in 7 seconds.
  it("a read that is mounted again and again after a failure is not sent again", async () => {
    const rounds = async (client: QueryClient) => {
      let requests = 0;
      for (let round = 0; round < 20; round += 1) {
        const observer = new QueryObserver(client, {
          queryKey: ["home"],
          retry: false,
          queryFn: () => {
            requests += 1;
            return Promise.reject(failed(500));
          },
        });
        const stop = observer.subscribe(() => {});
        await new Promise((resolve) => setTimeout(resolve, 1));
        stop();
      }
      return requests;
    };
    expect(await rounds(new QueryClient())).toBe(20);
    expect(await rounds(new AppQueryClient())).toBe(1);
  });

  it("asks although the browser says it is offline, so the failure is known", () => {
    const { queries, mutations } = new AppQueryClient().getDefaultOptions();
    expect([queries?.networkMode, mutations?.networkMode]).toEqual(["always", "always"]);
  });

  it("an app keeps its own options next to the policy", () => {
    const { queries } = new AppQueryClient({
      defaultOptions: { queries: { staleTime: 7 } },
    }).getDefaultOptions();
    expect(queries?.staleTime).toBe(7);
    expect(queries?.retry).toBe(retryRead);
  });
});

describe("AppQueryClient", () => {
  let stop = () => {};
  afterEach(() => stop());

  it("asks again when the data changed during the first load", async () => {
    const client = new AppQueryClient();
    const list = setup(client);
    stop = list.stop;
    // The list is loading; a team is created meanwhile.
    void client.invalidateQueries({ queryKey: [["auth"]] });
    await list.answer(["old"]);
    // The first answer is shown at once, and the refresh is on its way.
    expect(list.observer.getCurrentResult().data).toEqual(["old"]);
    expect(list.requests()).toBe(2);
    await list.answer(["old", "new"]);
    expect(list.observer.getCurrentResult().data).toEqual(["old", "new"]);
    expect(list.requests()).toBe(2);
  });

  it("documents why: a plain QueryClient keeps the older answer", async () => {
    const client = new QueryClient();
    const list = setup(client);
    stop = list.stop;
    void client.invalidateQueries({ queryKey: [["auth"]] });
    await list.answer(["old"]);
    expect(list.requests()).toBe(1);
    expect(list.observer.getCurrentResult().isStale).toBe(false);
  });

  it("refetches once for a burst of invalidations", async () => {
    const client = new AppQueryClient();
    const list = setup(client);
    stop = list.stop;
    for (let i = 0; i < 5; i += 1) void client.invalidateQueries({ queryKey: [["auth"]] });
    await list.answer(["old"]);
    await list.answer(["new"]);
    expect(list.requests()).toBe(2);
  });

  it("does not repeat a first load that failed, and works again after it", async () => {
    const client = new AppQueryClient();
    const list = setup(client);
    stop = list.stop;
    void client.invalidateQueries({ queryKey: [["auth"]] });
    await list.fail();
    expect(list.requests()).toBe(1);
    void list.observer.refetch();
    void client.invalidateQueries({ queryKey: [["auth"]] });
    await list.answer(["old"]);
    expect(list.requests()).toBe(3);
  });

  it("leaves other queries and loaded queries to TanStack", async () => {
    const client = new AppQueryClient();
    const list = setup(client);
    stop = list.stop;
    void client.invalidateQueries({ queryKey: [["catalog"]] });
    await list.answer(["a"]);
    expect(list.requests()).toBe(1);
    void client.invalidateQueries({ queryKey: [["auth"]] });
    await list.answer(["b"]);
    expect(list.requests()).toBe(2);
  });

  it("cancelRefetch false: shows the running answer, then asks once more", async () => {
    const client = new AppQueryClient();
    const list = setup(client);
    stop = list.stop;
    await list.answer(["a"]);
    const changed = () =>
      void client.invalidateQueries({ queryKey: [["auth"]] }, { cancelRefetch: false });
    changed();
    expect(list.requests()).toBe(2);
    // More changes while the refetch runs: it is neither canceled nor repeated.
    for (let i = 0; i < 5; i += 1) changed();
    expect(list.requests()).toBe(2);
    await list.answer(["b"]);
    expect(list.observer.getCurrentResult().data).toEqual(["b"]);
    expect(list.requests()).toBe(3);
    await list.answer(["c"]);
    expect(list.observer.getCurrentResult().data).toEqual(["c"]);
    expect(list.requests()).toBe(3);
  });

  it("cancelRefetch false: asks again when the running refetch fails", async () => {
    const client = new AppQueryClient();
    const list = setup(client);
    stop = list.stop;
    await list.answer(["a"]);
    for (let i = 0; i < 2; i += 1) {
      void client.invalidateQueries({ queryKey: [["auth"]] }, { cancelRefetch: false });
    }
    await list.fail();
    expect(list.requests()).toBe(3);
    await list.answer(["b"]);
    expect(list.observer.getCurrentResult().data).toEqual(["b"]);
    expect(list.requests()).toBe(3);
  });

  it("cancelRefetch false: a fetch that replaced the running one is kept", async () => {
    const client = new AppQueryClient();
    const list = setup(client);
    stop = list.stop;
    await list.answer(["a"]);
    for (let i = 0; i < 2; i += 1) {
      void client.invalidateQueries({ queryKey: [["auth"]] }, { cancelRefetch: false });
    }
    // A save on the page cancels the running refetch and starts its own.
    void client.invalidateQueries({ queryKey: [["auth"]] });
    await list.answer(["canceled"]);
    expect(list.requests()).toBe(3);
    await list.answer(["b"]);
    expect(list.observer.getCurrentResult().data).toEqual(["b"]);
    expect(list.requests()).toBe(3);
  });

  it("only marks the query stale with refetchType none", async () => {
    const client = new AppQueryClient();
    const list = setup(client);
    stop = list.stop;
    void client.invalidateQueries({ queryKey: [["auth"]], refetchType: "none" });
    await list.answer(["a"]);
    expect(list.requests()).toBe(1);
    expect(list.observer.getCurrentQuery().state.isInvalidated).toBe(true);
  });
});
