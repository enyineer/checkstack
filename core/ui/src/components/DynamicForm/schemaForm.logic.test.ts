import { describe, expect, it } from "bun:test";

import { errorSummary, isDirty, mergeProblems } from "./schemaForm.logic";
import { enumOptionLabel, fieldPlaceholder, pairsToRecord, recordToPairs, secretReference, secretReferenceName } from "./fieldHints.logic";
import {
  createOptionsResolverProxy,
  indexContributedResolvers,
  mergeOptionPages,
  normalizeOptionsResult,
  searchesOnServer,
  waitForResolver,
} from "./optionsResolvers.logic";

describe("schemaForm logic", () => {
  it("ignores key order and undefined leaves when deciding dirty", () => {
    expect(isDirty({ value: { a: 1, b: undefined }, initialValue: { a: 1 } })).toBe(false);
    expect(isDirty({ value: { b: 2, a: 1 }, initialValue: { a: 1, b: 2 } })).toBe(false);
    expect(isDirty({ value: { a: 2 }, initialValue: { a: 1 } })).toBe(true);
  });

  it("orders the error summary like the form", () => {
    const items = errorSummary({
      problems: [
        { path: "b", kind: "required", message: "B" },
        { path: "a.x", kind: "format", message: "A" },
      ],
      fieldOrder: ["a", "b"],
    });
    expect(items.map((item) => item.fieldKey)).toEqual(["a", "b"]);
  });

  it("adds server problems the client did not report", () => {
    expect(
      mergeProblems({
        client: [{ path: "a", kind: "required", message: "A" }],
        server: { a: "server a", b: "server b" },
      }).map((problem) => problem.message),
    ).toEqual(["A", "server b"]);
  });
});

describe("field hints", () => {
  it("labels enum values", () => {
    expect(enumOptionLabel({ value: "GET", labels: { GET: { label: "Get" } } })).toBe("Get");
    expect(enumOptionLabel({ value: "PUT", labels: undefined })).toBe("PUT");
  });

  it("prefers placeholder, then example, then default", () => {
    expect(fieldPlaceholder({ propSchema: { type: "string", "x-placeholder": "p", examples: ["e"] } })).toBe("p");
    expect(fieldPlaceholder({ propSchema: { type: "string", examples: ["e"] } })).toBe("e.g. e");
    expect(fieldPlaceholder({ propSchema: { type: "string", default: "d" } })).toBe("Default: d");
  });

  it("round-trips key-value records and drops blank keys", () => {
    expect(recordToPairs({ a: "1" })).toEqual([{ key: "a", value: "1" }]);
    expect(pairsToRecord([{ key: " a ", value: "1" }, { key: "", value: "x" }])).toEqual({ a: "1" });
    expect(pairsToRecord([])).toBeUndefined();
  });

  it("reads and writes stored secret references", () => {
    expect(secretReferenceName(secretReference("API_TOKEN"))).toBe("API_TOKEN");
    expect(secretReferenceName("plain")).toBeUndefined();
  });
});

describe("options resolvers", () => {
  it("waits for a lazily registered resolver and times out with a clear error", async () => {
    let clock = 0;
    let registered: (() => string) | undefined;
    const found = waitForResolver({
      name: "x",
      lookup: () => registered,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        registered = () => "ok";
      },
    });
    expect((await found)()).toBe("ok");
    await expect(
      waitForResolver({ name: "missing", lookup: () => undefined, timeoutMs: 10, now: () => clock, sleep: async (ms) => { clock += ms; } }),
    ).rejects.toThrow('No options resolver registered for "missing"');
  });

  it("indexes contributions, first owner wins", () => {
    const first = async () => ({ items: [] });
    const index = indexContributedResolvers({
      extensions: [
        { metadata: { resolver: "a", resolve: first } },
        { metadata: { resolver: "a", resolve: async () => ({ items: [{ value: "x", label: "x" }] }) } },
      ],
    });
    expect(index.get("a")).toBe(first);
  });

  it("prefers a contributed resolver, else the page's, and passes host values", async () => {
    const calls: unknown[] = [];
    const proxy = createOptionsResolverProxy({
      getExplicit: () => ({
        page: async () => [{ value: "p", label: "Page" }],
        owned: async () => [{ value: "wrong", label: "wrong" }],
      }),
      getContributed: () =>
        new Map([
          [
            "owned",
            async (args: { hostValues: Readonly<Record<string, unknown>> }) => {
              calls.push(args.hostValues);
              return { items: [{ value: "c", label: "Contributed" }] };
            },
          ],
        ]),
      getArgs: () => ({ hostValues: { strategy: "x" }, rpcApi: {} as never }),
    });
    expect(await proxy.page({})).toEqual([{ value: "p", label: "Page" }]);
    expect(await proxy.owned({})).toEqual({
      items: [{ value: "c", label: "Contributed" }],
    });
    expect(calls).toEqual([{ strategy: "x" }]);
  });

  it("threads query, cursor, limit and signal to a contributed resolver and resolves Text labels", async () => {
    const seen: unknown[] = [];
    const signal = new AbortController().signal;
    const proxy = createOptionsResolverProxy({
      getExplicit: () => undefined,
      getContributed: () =>
        new Map([
          [
            "big",
            async (args: { query?: string; cursor?: string; limit?: number; signal?: AbortSignal }) => {
              seen.push([args.query, args.cursor, args.limit, args.signal]);
              return {
                items: [{ value: "a", label: "A", description: "Alpha" }],
                nextCursor: "n2",
              };
            },
          ],
        ]),
      getArgs: () => ({ hostValues: {}, rpcApi: {} as never }),
    });
    const result = await proxy.big({}, { query: "al", cursor: "n1", limit: 25, signal });
    expect(seen).toEqual([["al", "n1", 25, signal]]);
    expect(result).toEqual({
      items: [{ value: "a", label: "A", description: "Alpha" }],
      nextCursor: "n2",
    });
  });

  it("normalizes a plain array to one complete page and detects server-side search", () => {
    expect(normalizeOptionsResult({ result: [{ value: "a", label: "A" }] })).toEqual({
      items: [{ value: "a", label: "A" }],
    });
    expect(searchesOnServer({ page: { items: [] } })).toBe(false);
    expect(searchesOnServer({ page: { items: [], nextCursor: "c" } })).toBe(true);
    expect(searchesOnServer({ page: { items: [], truncated: true } })).toBe(true);
  });

  it("merges a next page without duplicating options", () => {
    const merged = mergeOptionPages({
      shown: [{ value: "a", label: "A" }],
      next: [{ value: "a", label: "A" }, { value: "b", label: "B" }],
    });
    expect(merged.map((option) => option.value)).toEqual(["a", "b"]);
  });
});
