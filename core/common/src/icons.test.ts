import { describe, expect, it } from "bun:test";
import { isAllowedIconUrl, pluginIconSchema, sanitizeSvg } from "./icons";

const GOOD =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="currentColor"/></svg>';

describe("sanitizeSvg", () => {
  it("keeps a plain logo and is idempotent", () => {
    const once = sanitizeSvg({ svg: GOOD });
    expect(once).toContain('viewBox="0 0 24 24"');
    expect(once).toContain('fill="currentColor"');
    expect(sanitizeSvg({ svg: once ?? "" })).toBe(once);
  });

  it("keeps gradients with url(#id) paint refs", () => {
    const svg =
      '<svg viewBox="0 0 8 8"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><rect width="8" height="8" fill="url(#g)"/></svg>';
    const out = sanitizeSvg({ svg });
    expect(out).toContain("<linearGradient");
    expect(out).toContain('fill="url(#g)"');
  });

  const vectors: Record<string, string> = {
    script: '<svg><script>alert(1)</script><path d="M0 0"/></svg>',
    onload: '<svg onload="alert(1)"><path d="M0 0" onclick="x()"/></svg>',
    foreignObject:
      '<svg><foreignObject><iframe src="x"/></foreignObject><path d="M0 0"/></svg>',
    style:
      '<svg><style>*{background:url(http://x)}</style><path d="M0 0" style="fill:red"/></svg>',
    jsHref: '<svg><path d="M0 0" href="javascript:alert(1)"/></svg>',
    externalHref:
      '<svg><path d="M0 0" xlink:href="http://evil/x.svg#a"/></svg>',
    use: '<svg><use href="http://evil/x.svg#a"/><path d="M0 0"/></svg>',
    externalUrl: '<svg><path d="M0 0" fill="url(http://evil/x)"/></svg>',
    dataUri: '<svg><path d="M0 0" fill="data:text/html,x"/></svg>',
    image: '<svg><image href="http://evil/a.png"/><path d="M0 0"/></svg>',
    entity: '<svg><path d="M0 0" fill="&#106;avascript:x"/></svg>',
  };
  for (const [name, svg] of Object.entries(vectors)) {
    it(`neutralizes ${name}`, () => {
      const out = sanitizeSvg({ svg });
      const text = out ?? "";
      expect(text).not.toMatch(
        /script|onload|onclick|foreignObject|<style|style=|javascript|evil|data:|<use|<image|iframe|http:/i,
      );
      expect(text).not.toMatch(/&#/);
    });
  }

  it("rejects non-svg, empty and malformed input", () => {
    expect(sanitizeSvg({ svg: "<div><path d='M0 0'/></div>" })).toBeUndefined();
    expect(sanitizeSvg({ svg: "<svg></svg>" })).toBeUndefined();
    expect(sanitizeSvg({ svg: "<svg><path d='M0 0'></svg>" })).toBeUndefined();
    expect(sanitizeSvg({ svg: '<svg><path d="M0 0"/' })).toBeUndefined();
    expect(sanitizeSvg({ svg: "x".repeat(20_000) })).toBeUndefined();
  });

  it("drops comments, CDATA and doctypes", () => {
    const out = sanitizeSvg({
      svg: '<?xml version="1.0"?><!DOCTYPE svg><svg><!-- c --><path d="M0 0"/><![CDATA[<script>]]></svg>',
    });
    expect(out).toBe('<svg><path d="M0 0"/></svg>');
  });

  it("re-escapes attribute values", () => {
    const out = sanitizeSvg({
      svg: '<svg><path d="M0 0" id="a&quot;b"/></svg>',
    });
    expect(out).toContain('id="a&quot;b"');
  });
});

describe("isAllowedIconUrl", () => {
  it("accepts https, same-origin paths and small data images", () => {
    expect(isAllowedIconUrl({ url: "https://cdn.example.com/a.svg" })).toBe(
      true,
    );
    expect(isAllowedIconUrl({ url: "/assets/logo.png" })).toBe(true);
    expect(isAllowedIconUrl({ url: "data:image/png;base64,AAAA" })).toBe(true);
  });
  it("rejects everything else", () => {
    for (const url of [
      "javascript:alert(1)",
      "http://x/a.png",
      "//evil/a.png",
      "data:text/html;base64,AAAA",
      "data:image/gif;base64,AAAA",
      "/a b",
      "",
      `https://x/${"a".repeat(3000)}`,
    ]) {
      expect(isAllowedIconUrl({ url })).toBe(false);
    }
  });
});

describe("pluginIconSchema", () => {
  it("accepts names, svg and url icons; rejects bad ones", () => {
    expect(pluginIconSchema.safeParse("Github").success).toBe(true);
    expect(pluginIconSchema.safeParse({ svg: GOOD }).success).toBe(true);
    expect(pluginIconSchema.safeParse({ url: "https://x/y.png" }).success).toBe(
      true,
    );
    expect(
      pluginIconSchema.safeParse({ svg: "<svg><script/></svg>" }).success,
    ).toBe(false);
    expect(pluginIconSchema.safeParse({ url: "javascript:1" }).success).toBe(
      false,
    );
    expect(
      pluginIconSchema.safeParse({ url: "https://x", extra: 1 }).success,
    ).toBe(false);
  });
});
