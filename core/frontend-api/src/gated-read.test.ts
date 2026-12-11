import { describe, expect, it } from "bun:test";
import {
  emptyStateTitle,
  readScopeOf,
  readyData,
  resolveReadState,
  staticRead,
  type GatedRead,
  type ReadQuerySnapshot,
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
    expect(readScopeOf({ filtered: true, viaGlobalRule: false })).toBe("visible");
    expect(readScopeOf({ filtered: true, viaGlobalRule: true })).toBe("all");
    expect(readScopeOf({ filtered: false, viaGlobalRule: false })).toBe("all");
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
