import { describe, expect, it } from "bun:test";
import {
  emptyStateTitle,
  coverageOf,
  readyData,
  resolveReadState,
  mergeReads,
  staticRead,
  type GatedRead,
  type ReadQuerySnapshot,
  isObjectMissing,
  isRefusal,
} from "./gated-read";
import type { QueryProcedure } from "./orpc-query";

const snapshot = <T,>(
  overrides: Partial<ReadQuerySnapshot<T>> = {},
): ReadQuerySnapshot<T> => ({
  data: undefined,
  error: null,
  isError: false,
  isPlaceholderData: false,
  dataUpdatedAt: 0,
  ...overrides,
});

const base = { callerEnabled: true, allowed: true, accessLoading: false, scope: "all" as const };

describe("resolveReadState", () => {
  it("is loading while the verdict resolves", () => {
    expect(
      resolveReadState({ ...base, allowed: false, accessLoading: true, query: snapshot() }),
    ).toEqual({ state: "loading" });
  });

  it("is denied for a caller who may not call the procedure", () => {
    expect(resolveReadState({ ...base, allowed: false, query: snapshot() })).toEqual({
      state: "denied",
    });
  });

  it("is an error for a failed read, even over stale data", () => {
    const error = new Error("boom");
    expect(
      resolveReadState({ ...base, query: snapshot({ isError: true, error, data: ["a"] }) }),
    ).toEqual({ state: "error", error });
  });

  it("keeps the last answer of a read that seeds a form, but not over a refusal", () => {
    const failed = (error: Error, data?: string[]) =>
      resolveReadState({
        ...base,
        keepOnError: true,
        query: snapshot({ isError: true, error, ...(data ? { data } : {}) }),
      }).state;
    expect(failed(new Error("boom"), ["a"])).toBe("ready");
    expect(failed(new Error("boom"))).toBe("error");
    expect(failed(Object.assign(new Error("gone"), { code: "NOT_FOUND" }), ["a"])).toBe("error");
  });

  it("says that kept data may be out of date, also when merged", () => {
    const error = new Error("boom");
    const kept = resolveReadState({
      ...base,
      keepOnError: true,
      query: snapshot({ isError: true, error, data: ["a"] }),
    });
    expect(kept).toMatchObject({ state: "ready", refreshError: error });
    expect(
      mergeReads({
        reads: [
          staticRead({ state: "ready", data: 1 }),
          staticRead({ state: "ready", data: 2, refreshError: error }),
        ],
        combine: (all) => all,
      }),
    ).toMatchObject({ state: "ready", refreshError: error });
  });

  it("is idle for a read the caller disabled", () => {
    expect(resolveReadState({ ...base, callerEnabled: false, query: snapshot() })).toEqual({
      state: "idle",
    });
  });

  it("is ready with the data and its scope", () => {
    expect(
      resolveReadState({
        ...base,
        scope: "visible",
        query: snapshot({ data: [] as string[], dataUpdatedAt: 5 }),
      }),
    ).toEqual({
      state: "ready",
      data: [],
      scope: "visible",
      isPlaceholderData: false,
      dataUpdatedAt: 5,
    });
  });

  it("is loading while an allowed read has no data yet", () => {
    expect(resolveReadState({ ...base, query: snapshot() })).toEqual({ state: "loading" });
  });
});

describe("read scope and empty-state wording", () => {
  it("is visible only for a filtered read without the global rule", () => {
    expect(coverageOf({ filtered: true, viaGlobalRule: false })).toBe("visible");
    expect(coverageOf({ filtered: true, viaGlobalRule: true })).toBe("all");
    expect(coverageOf({ filtered: false, viaGlobalRule: false })).toBe("all");
  });

  it("never words a filtered empty result as a global all-clear", () => {
    expect(emptyStateTitle({ resource: "incidents", scope: "all" })).toBe("No incidents yet");
    expect(emptyStateTitle({ resource: "incidents", scope: "visible" })).toBe(
      "No incidents you can see",
    );
  });

  it("hands out data only for a ready read", () => {
    expect(readyData(staticRead({ state: "ready", data: [1] }))).toEqual([1]);
    expect(readyData(staticRead<number[]>({ state: "error", error: new Error("x") }))).toBe(
      undefined,
    );
  });
});

describe("isObjectMissing: a hidden object and a missing one are the same page", () => {
  const read = (code: string) =>
    staticRead<{ id: string }>({
      state: "error",
      error: Object.assign(new Error("x"), { code }),
    });

  it("is true for every way the server says no", () => {
    expect(isObjectMissing(staticRead({ state: "denied" }))).toBe(true);
    expect(isObjectMissing(read("FORBIDDEN"))).toBe(true);
    expect(isObjectMissing(read("NOT_FOUND"))).toBe(true);
    expect(isObjectMissing(staticRead({ state: "ready", data: null }))).toBe(true);
    expect(isObjectMissing(staticRead({ state: "ready", data: undefined }))).toBe(true);
  });

  it("is false for a failure, which offers a retry, and while it loads", () => {
    expect(isObjectMissing(read("INTERNAL_SERVER_ERROR"))).toBe(false);
    expect(isObjectMissing(staticRead({ state: "error", error: new Error("net") }))).toBe(false);
    expect(isObjectMissing(staticRead({ state: "loading" }))).toBe(false);
    expect(isObjectMissing(staticRead({ state: "idle" }))).toBe(false);
    expect(isObjectMissing(staticRead({ state: "ready", data: { id: "a" } }))).toBe(false);
  });

  it("reads nothing into values that are no error", () => {
    for (const value of [undefined, null, "FORBIDDEN", {}]) expect(isRefusal(value)).toBe(false);
  });
});

/**
 * Type-level proof (`bun run typecheck` compiles this file): the data of a read
 * is unreachable before narrowing on `ready`, and a plugin client exposes no
 * plain `useQuery`.
 */
export function typeLevelProof({
  read,
  procedure,
}: {
  read: GatedRead<string[]>;
  procedure: QueryProcedure<{ id: string }, string[]>;
}): number {
  // @ts-expect-error - `data` exists only in the `ready` state.
  const unnarrowed: string[] = read.data;
  // @ts-expect-error - destructuring `data` without narrowing does not compile either.
  const { data: destructured } = read;
  // @ts-expect-error - there is no ungated `useQuery` on a plugin client procedure.
  const plain = procedure.useQuery;
  void unnarrowed;
  void destructured;
  void plain;
  if (read.state === "error") return -1;
  if (read.state !== "ready") return 0;
  return read.data.length;
}
