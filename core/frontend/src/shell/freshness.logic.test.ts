import { describe, expect, it } from "bun:test";
import { SHELL_QUERY_META } from "@checkstack/frontend-api/host";
import {
  freshnessState,
  isFailedPageQuery,
  readPageQueries,
  type ObservedQuery,
} from "./freshness.logic";

const t = (s: number) => new Date(s * 1000);
const fresh = { oldestAt: t(6), failed: false };

describe("freshnessState", () => {
  it("stays stale after a reconnect until the page's data is loaded again", () => {
    const state = (oldest: number) =>
      freshnessState({
        isConnected: true,
        reads: { oldestAt: t(oldest), failed: false },
        paused: undefined,
        reconnectedAt: t(5),
      }).mode;
    expect(state(4)).toBe("stale");
    expect(state(6)).toBe("live");
  });

  it("is paused whenever the scope is paused", () => {
    expect(
      freshnessState({ isConnected: true, reads: fresh, paused: { at: t(3) } }),
    ).toEqual({ mode: "paused", pausedAt: t(3) });
  });

  it("is live with the age of the page's oldest data", () => {
    expect(
      freshnessState({ isConnected: true, reads: fresh, paused: undefined }),
    ).toEqual({ mode: "live", updatedAt: t(6) });
  });

  it("is stale when the socket is down", () => {
    expect(
      freshnessState({ isConnected: false, reads: fresh, paused: undefined }),
    ).toEqual({ mode: "stale", updatedAt: t(6) });
  });

  it("never says Live or Paused above a page that did not load", () => {
    const reads = { oldestAt: t(6), failed: true };
    expect(freshnessState({ isConnected: true, reads, paused: undefined })).toEqual({
      mode: "failed",
    });
    expect(freshnessState({ isConnected: true, reads, paused: { at: t(3) } })).toEqual({
      mode: "failed",
    });
  });
});

type Options = ObservedQuery["observers"][number]["options"];
const query = ({
  at = 5000,
  error,
  observers = [{}],
}: {
  at?: number;
  error?: unknown;
  observers?: Options[];
}): ObservedQuery => ({
  state: {
    status: error === undefined ? "success" : "error",
    dataUpdatedAt: at,
    error: error ?? null,
  },
  observers: observers.map((options) => ({ options })),
});
const boom = new Error("backend down");
const shell: Options = { meta: SHELL_QUERY_META };

describe("readPageQueries", () => {
  it("takes the OLDEST data the page shows", () => {
    expect(
      readPageQueries({ queries: [query({ at: 9000 }), query({ at: 2000 })] }),
    ).toEqual({ oldestAt: t(2), failed: false });
  });

  it("ignores pages before this one: their queries have no observer left", () => {
    expect(
      readPageQueries({
        queries: [query({ at: 1000, observers: [] }), query({ error: boom, observers: [] })],
      }),
    ).toEqual({ oldestAt: undefined, failed: false });
  });

  it("ignores the shell's own queries, failed or old", () => {
    expect(
      readPageQueries({
        queries: [
          query({ at: 1000, observers: [shell] }),
          query({ error: boom, observers: [shell] }),
          query({ at: 7000 }),
        ],
      }),
    ).toEqual({ oldestAt: t(7), failed: false });
  });

  it("reports a failure the page shares with the shell, but not its age", () => {
    expect(
      readPageQueries({ queries: [query({ at: 1000, observers: [shell, {}] })] }),
    ).toEqual({ oldestAt: undefined, failed: false });
    expect(
      readPageQueries({ queries: [query({ error: boom, observers: [shell, {}] })] }).failed,
    ).toBe(true);
  });

  it("ignores switched-off reads, and data that never goes stale", () => {
    expect(
      readPageQueries({
        queries: [
          query({ error: boom, observers: [{ enabled: false }] }),
          query({ at: 1000, observers: [{ staleTime: Number.POSITIVE_INFINITY }] }),
        ],
      }),
    ).toEqual({ oldestAt: undefined, failed: false });
  });

  it("does not call an answer a failure: no access and not found are pages", () => {
    for (const code of ["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"]) {
      expect(isFailedPageQuery(query({ error: { code } }))).toBe(false);
    }
    expect(isFailedPageQuery(query({ error: boom }))).toBe(true);
  });
});
