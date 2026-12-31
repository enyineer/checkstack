import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import React from "react";
import { act, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { readQueryOptions } from "./orpc-query";

/**
 * UX re-check M13: every read that was in flight when the app remounted (the
 * remount when the auth plugin replaces the access placeholder) was sent
 * twice, because a query whose function takes the abort signal is cancelled
 * when its last observer unmounts and fetched again by the next one.
 */
function fakeProc({ calls }: { calls: { count: number } }) {
  let resolve: (value: string) => void = () => {};
  const proc = {
    queryOptions: ({ input }: { input: { id: string } }) => ({
      queryKey: [["demo", "get"], { input, type: "query" }] as const,
      // oRPC's own query function reads the signal; readQueryOptions must not use it.
      queryFn: ({ signal }: { signal: AbortSignal }) => {
        void signal;
        throw new Error("the oRPC query function must not be used");
      },
    }),
    call: (_input: { id: string }) => {
      calls.count++;
      return new Promise<string>((done) => {
        resolve = done;
      });
    },
  };
  return { proc, resolve: (value: string) => resolve(value) };
}

function Reader({ proc }: { proc: ReturnType<typeof fakeProc>["proc"] }) {
  const options = readQueryOptions({ proc, input: { id: "a" } });
  const { data } = useQuery({ queryKey: options.queryKey, queryFn: options.queryFn });
  return <span>{data ?? "loading"}</span>;
}

describe("readQueryOptions", () => {
  it("keeps oRPC's query key", () => {
    const { proc } = fakeProc({ calls: { count: 0 } });
    expect(readQueryOptions({ proc, input: { id: "a" } }).queryKey).toEqual([
      ["demo", "get"],
      { input: { id: "a" }, type: "query" },
    ]);
  });

  it("sends an in-flight read once across a remount", async () => {
    const calls = { count: 0 };
    const { proc, resolve } = fakeProc({ calls });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
    const tree = (key: string) => (
      <QueryClientProvider client={client}>
        <React.Fragment key={key}>
          <Reader proc={proc} />
        </React.Fragment>
      </QueryClientProvider>
    );
    const view = render(tree("placeholder"));
    expect(calls.count).toBe(1);
    // The app remounts below the boundary while the read is in flight.
    act(() => {
      view.rerender(tree("real"));
    });
    await act(async () => {
      resolve("done");
      await Promise.resolve();
    });
    expect(calls.count).toBe(1);
    expect(await view.findByText("done")).toBeTruthy();
  });

  it("is load-bearing: a query function that reads the signal is sent again", async () => {
    let count = 0;
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
    function SignalReader() {
      const { data } = useQuery({
        queryKey: ["signal-reader"],
        queryFn: ({ signal }) => {
          count++;
          return new Promise<string>((done, fail) => {
            signal.addEventListener("abort", () => fail(new Error("aborted")));
            setTimeout(() => done("done"), 5);
          });
        },
      });
      return <span>{data ?? "loading"}</span>;
    }
    const tree = (key: string) => (
      <QueryClientProvider client={client}>
        <React.Fragment key={key}>
          <SignalReader />
        </React.Fragment>
      </QueryClientProvider>
    );
    const view = render(tree("placeholder"));
    act(() => {
      view.rerender(tree("real"));
    });
    expect(await view.findByText("done")).toBeTruthy();
    expect(count).toBe(2);
  });
});
