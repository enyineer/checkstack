import { describe, expect, it } from "bun:test";
import { fontPreloadTags } from "./font-preload";

describe("fontPreloadTags", () => {
  const bundle = [
    "assets/index-abc.js",
    "assets/atkinson-hyperlegible-next-latin-400-normal-AAAA.woff2",
    "assets/atkinson-hyperlegible-next-latin-400-normal-AAAA.woff",
    "assets/atkinson-hyperlegible-next-latin-500-normal-BBBB.woff2",
    "assets/atkinson-hyperlegible-next-latin-700-normal-CCCC.woff2",
    "assets/atkinson-hyperlegible-next-latin-ext-400-normal-DDDD.woff2",
    "assets/atkinson-hyperlegible-mono-latin-400-normal-EEEE.woff2",
  ];

  it("preloads only the latin 400 and 700 woff2 faces of the sans family", () => {
    const tags = fontPreloadTags({ fileNames: bundle, base: "/" });
    expect(tags.map((t) => t.attrs?.href)).toEqual([
      "/assets/atkinson-hyperlegible-next-latin-400-normal-AAAA.woff2",
      "/assets/atkinson-hyperlegible-next-latin-700-normal-CCCC.woff2",
    ]);
  });

  it("emits crossorigin font preloads (required for fonts)", () => {
    const [tag] = fontPreloadTags({ fileNames: bundle, base: "/" });
    expect(tag.tag).toBe("link");
    expect(tag.attrs).toMatchObject({
      rel: "preload",
      as: "font",
      type: "font/woff2",
      crossorigin: "",
    });
  });

  it("respects a non-root base", () => {
    const tags = fontPreloadTags({ fileNames: bundle, base: "/app" });
    expect(tags[0].attrs?.href).toBe(
      "/app/assets/atkinson-hyperlegible-next-latin-400-normal-AAAA.woff2",
    );
  });

  it("emits nothing when the bundle has no fonts (dev)", () => {
    expect(fontPreloadTags({ fileNames: [], base: "/" })).toEqual([]);
  });
});
