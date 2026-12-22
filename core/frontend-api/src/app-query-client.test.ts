import { afterEach, describe, expect, it } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { AppQueryClient } from "./app-query-client";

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
