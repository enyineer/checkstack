import { describe, expect, it } from "bun:test";
import { findDuplicatedSingletons, findUnhashedAssets } from "./chunk-singleton-guard";

describe("findDuplicatedSingletons", () => {
  it("flags a singleton module printed into two chunks", () => {
    const react = "/r/node_modules/.bun/react@19/node_modules/react/index.js";
    const result = findDuplicatedSingletons({
      chunkModules: { "a.js": [react, "/r/x.ts"], "b.js": [react] },
    });
    expect(result).toEqual([{ id: react, chunks: ["a.js", "b.js"] }]);
  });
  it("flags frontend-api, query and ui provider modules", () => {
    const ids = [
      "/r/core/frontend-api/src/api-context.ts",
      "/r/node_modules/@tanstack/react-query/build/modern/index.js",
      "/r/core/ui/src/components/ThemeProvider.tsx",
    ];
    const dup = findDuplicatedSingletons({
      chunkModules: { "a.js": ids, "b.js": ids },
    });
    expect(dup.map((d) => d.id).toSorted()).toEqual([...ids].toSorted());
  });
  it("ignores duplicated non-singleton helpers and single-copy singletons", () => {
    expect(
      findDuplicatedSingletons({
        chunkModules: {
          "a.js": ["/r/core/ui/src/lib/format.ts", "/r/node_modules/react/index.js"],
          "b.js": ["/r/core/ui/src/lib/format.ts"],
        },
      }),
    ).toEqual([]);
  });
});

describe("findUnhashedAssets", () => {
  it("flags assets without a content hash, ignores hashed and non-asset files", () => {
    expect(
      findUnhashedAssets({
        fileNames: [
          "assets/index-DxQ3k1aB.js",
          "assets/worker.js",
          "assets/mf-manifest.json",
          "index.html",
        ],
      }),
    ).toEqual(["assets/mf-manifest.json", "assets/worker.js"]);
  });
});
