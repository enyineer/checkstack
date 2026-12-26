import { beforeAll, describe, expect, it } from "bun:test";
import { loadXmlCodec } from "./xml-codec";
import {
  allContainerPaths,
  ancestorPaths,
  countNodes,
  defaultExpanded,
  flattenVisible,
  parseBody,
  prefersRaw,
  TREE_MAX_BYTES,
  TREE_MAX_NODES,
} from "./tree.logic";

// Ajv / the XML parser load lazily in the app; the app primes them on mount.
beforeAll(async () => {
  await loadXmlCodec();
});

const value = { data: { status: "ok", items: [{ id: 1 }, { id: 2 }] }, count: 2 };

describe("flattenVisible", () => {
  it("shows only top-level rows when nothing is expanded", () => {
    const rows = flattenVisible({ value, expanded: new Set() });
    expect(rows.map((row) => row.path)).toEqual(["$.data", "$.count"]);
    expect(rows[0]).toMatchObject({ level: 1, setSize: 2, posInSet: 1, expandable: true, expanded: false });
    expect(rows[1]).toMatchObject({ level: 1, setSize: 2, posInSet: 2, expandable: false, type: "number" });
  });

  it("descends into expanded containers with true level / setsize / posinset", () => {
    const rows = flattenVisible({ value, expanded: new Set(["$.data", "$.data.items"]) });
    expect(rows.map((row) => row.path)).toEqual([
      "$.data",
      "$.data.status",
      "$.data.items",
      "$.data.items[0]",
      "$.data.items[1]",
      "$.count",
    ]);
    const item1 = rows.find((row) => row.path === "$.data.items[1]")!;
    expect(item1).toMatchObject({ level: 3, setSize: 2, posInSet: 2, parentPath: "$.data.items", key: 1 });
  });

  it("renders a scalar root as one row", () => {
    expect(flattenVisible({ value: 42, expanded: new Set() })).toMatchObject([
      { path: "$", level: 1, type: "number" },
    ]);
  });

  it("quotes keys that are not identifiers", () => {
    const rows = flattenVisible({ value: { "content-type": "x" }, expanded: new Set() });
    expect(rows[0]!.path).toBe('$["content-type"]');
  });

  it("treats empty containers as leaves", () => {
    const rows = flattenVisible({ value: { a: [], b: {} }, expanded: new Set(["$.a"]) });
    expect(rows.every((row) => !row.expandable)).toBe(true);
  });
});

describe("expansion helpers", () => {
  it("expands the first levels by default", () => {
    expect([...defaultExpanded({ value, depth: 2 })]).toEqual(["$", "$.data"]);
    expect(defaultExpanded({ value, depth: 3 }).has("$.data.items")).toBe(true);
  });

  it("collects every container path", () => {
    const all = allContainerPaths({ value });
    expect(all.has("$.data.items[1]")).toBe(true);
    expect(all.has("$.count")).toBe(false);
  });

  it("lists ancestors of a path", () => {
    expect(ancestorPaths("$.a.b[2].c")).toEqual(["$", "$.a", "$.a.b", "$.a.b[2]"]);
    expect(ancestorPaths("$['x.y'].z")).toEqual(["$", "$['x.y']"]);
  });
});

describe("countNodes", () => {
  it("counts every node and stops at the cap", () => {
    expect(countNodes({ value, cap: 100 })).toBe(9);
    expect(countNodes({ value: Array.from({ length: 50 }, () => 1), cap: 10 })).toBe(11);
  });
});

describe("parseBody", () => {
  it("parses JSON", () => {
    const parsed = parseBody({ text: '{"a":[1,2]}', contentType: "application/json" });
    expect(parsed).toEqual({ format: "json", value: { a: [1, 2] }, nodeCount: 4 });
  });

  it("falls back to text for invalid JSON with a reason", () => {
    const parsed = parseBody({ text: "{nope", contentType: "application/json" });
    expect(parsed.format).toBe("text");
    expect("error" in parsed && parsed.error).toContain("Not valid JSON");
  });

  it("parses XML into a tree with @attributes", () => {
    const parsed = parseBody({
      text: '<feed version="2"><entry>a</entry><entry>b</entry></feed>',
      contentType: "application/xml",
    });
    expect(parsed.format).toBe("xml");
    expect(parsed.format === "xml" && parsed.value).toEqual({
      feed: { entry: ["a", "b"], "@version": "2" },
    });
  });

  it("reports invalid XML", () => {
    const parsed = parseBody({ text: "<a><b></a>", contentType: "text/xml" });
    expect(parsed.format).toBe("text");
  });

  it("treats other bodies as text", () => {
    expect(parseBody({ text: "hello" })).toEqual({ format: "text" });
  });
});

describe("prefersRaw", () => {
  it("opens big bodies raw", () => {
    expect(prefersRaw({ byteLength: 10 })).toBe(false);
    expect(prefersRaw({ byteLength: TREE_MAX_BYTES + 1 })).toBe(true);
    expect(prefersRaw({ byteLength: 10, nodeCount: TREE_MAX_NODES + 1 })).toBe(true);
  });
});
