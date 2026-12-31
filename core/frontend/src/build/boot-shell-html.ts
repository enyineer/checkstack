import type { Plugin } from "vite";
import {
  injectBootShell,
  type BootShellTokens,
} from "../boot/boot-shell";

/**
 * Inject the shared boot shell (stylesheet + static root, see
 * `src/boot/boot-shell.ts`) into `index.html` in dev and build, so the static
 * splash and React's `ShellSkeleton` come from one source.
 */
export function bootShellHtmlPlugin({
  tokens,
}: {
  tokens: BootShellTokens;
}): Plugin {
  return {
    name: "checkstack:boot-shell-html",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => injectBootShell({ html, tokens }),
    },
  };
}
