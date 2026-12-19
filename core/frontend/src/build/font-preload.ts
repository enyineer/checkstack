import type { HtmlTagDescriptor, Plugin } from "vite";

/**
 * Preload ONLY the two faces every first paint needs - Atkinson Hyperlegible
 * Next latin 400 (body) and 700 (headings, the wordmark) - so text renders in
 * the right face without a swap flash. Every other face (500, the mono
 * family, latin-ext) still loads on demand from its `@font-face` rule.
 *
 * The woff2 files are bundled from `@fontsource` (hashed names), so the links
 * can only be written once the bundle exists: the plugin reads the emitted
 * asset names in `transformIndexHtml` during `vite build` and does nothing in
 * dev. `emitPublicHtml` copies the finished `index.html`, so the
 * custom-domain `public.html` carries the same preloads.
 */
const PRELOAD_FACE =
  /atkinson-hyperlegible-next-latin-(400|700)-normal[^/]*\.woff2$/;

export function fontPreloadTags({
  fileNames,
  base,
}: {
  fileNames: readonly string[];
  base: string;
}): HtmlTagDescriptor[] {
  const prefix = base.endsWith("/") ? base : `${base}/`;
  return fileNames
    .filter((name) => PRELOAD_FACE.test(name))
    .toSorted()
    .map((name) => ({
      tag: "link",
      attrs: {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: `${prefix}${name}`,
        crossorigin: "",
      },
      injectTo: "head-prepend" as const,
    }));
}

export function fontPreloadPlugin(): Plugin {
  let base = "/";
  return {
    name: "checkstack:font-preload",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        if (!ctx.bundle) return;
        return fontPreloadTags({ fileNames: Object.keys(ctx.bundle), base });
      },
    },
  };
}
