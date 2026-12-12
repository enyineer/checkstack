import { describe, expect, it } from "bun:test";

import { errorSummary, isDirty, mergeProblems } from "./schemaForm.logic";
import { enumOptionLabel, fieldPlaceholder, pairsToRecord, recordToPairs, secretReference, secretReferenceName } from "./fieldHints.logic";
import { createOptionsResolverProxy, indexContributedResolvers, waitForResolver } from "./optionsResolvers.logic";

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
    const first = async () => [];
    const index = indexContributedResolvers({
      extensions: [
        { metadata: { resolver: "a", resolve: first } },
        { metadata: { resolver: "a", resolve: async () => [{ value: "x", label: "x" }] } },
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
              return [{ value: "c", label: "Contributed" }];
            },
          ],
        ]),
      getArgs: () => ({ hostValues: { strategy: "x" }, rpcApi: {} as never }),
    });
    expect(await proxy.page({})).toEqual([{ value: "p", label: "Page" }]);
    expect(await proxy.owned({})).toEqual([{ value: "c", label: "Contributed" }]);
    expect(calls).toEqual([{ strategy: "x" }]);
  });
});
