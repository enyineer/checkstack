import { blendHex } from "../../tokens/color";
import { porcelainTokens, type PorcelainTheme } from "../../tokens/porcelain";

/**
 * Pure theme-mapping constants for the Monaco editor. Extracted here (and not
 * inlined in TypefoxEditor.tsx) so the logic can be unit-tested without
 * importing browser-only Monaco modules.
 */

/**
 * Maps the app's resolved theme to the matching Monaco built-in theme
 * identifier. Only the two built-in standalone themes are used: the VS Code
 * 'Default Dark Modern' theme would require the extension-host theme-defaults
 * extension, which the standalone setup omits.
 */
export const MONACO_THEME_MAP: Record<"light" | "dark", string> = {
  light: "vs",
  dark: "vs-dark",
};

/**
 * Accessible variants of the built-in Monaco themes. The stock `vs` theme paints
 * `attribute.name` tokens (shell options such as `-euo`, HTML attributes) pure
 * `#ff0000`, which is 3.99:1 on the white editor background and fails WCAG AA
 * (4.5:1). These themes inherit the token colors from the built-in one, replace
 * the failing ones, and take every surface (background, gutter, selection,
 * cursor, suggestion list) from the Porcelain tokens. They are defined with
 * `monaco.editor.defineTheme` AFTER the VS Code services are up (the same gate
 * as `setTheme`), so the editor starts on the built-in theme and switches on
 * `apiReady`.
 */
export interface MonacoThemeDefinition {
  base: "vs" | "vs-dark";
  inherit: true;
  rules: { token: string; foreground: string }[];
  colors: Record<string, string>;
}

export const MONACO_A11Y_THEME_NAME: Record<"light" | "dark", string> = {
  light: "checkstack-light",
  dark: "checkstack-dark",
};

/**
 * The editor's surfaces in the app's own palette. The stock white and #1E1E1E
 * backgrounds are no card and no field of ours. Monaco takes literal colors
 * only, so this reads the token module, not the CSS variables.
 */
function editorColors({ theme }: { theme: PorcelainTheme }): Record<string, string> {
  const p = porcelainTokens[theme];
  const tint = (alpha: number) => blendHex({ top: p.link, bottom: p.surface, alpha });
  return {
    "editor.background": p.surface,
    "editor.foreground": p.ink,
    "editorGutter.background": p.surface,
    "editorLineNumber.foreground": p.muted,
    "editorLineNumber.activeForeground": p.ink,
    "editorCursor.foreground": p.link,
    "editor.selectionBackground": tint(p.selectionAlpha * 1.6),
    "editor.inactiveSelectionBackground": tint(p.selectionAlpha),
    "editor.lineHighlightBorder": p.border,
    "editorIndentGuide.background1": p.border,
    "editorWidget.background": p.surface,
    "editorWidget.foreground": p.ink,
    "editorWidget.border": p.borderStrong,
    "editorHoverWidget.background": p.surface,
    "editorHoverWidget.foreground": p.ink,
    "editorHoverWidget.border": p.borderStrong,
    "editorSuggestWidget.background": p.surface,
    "editorSuggestWidget.foreground": p.ink,
    "editorSuggestWidget.border": p.borderStrong,
    "editorSuggestWidget.selectedBackground": tint(p.selectionAlpha),
    "editorSuggestWidget.selectedForeground": p.ink,
    "editorSuggestWidget.highlightForeground": p.link,
    "editorSuggestWidget.focusHighlightForeground": p.link,
  };
}

export const MONACO_A11Y_THEMES: Record<"light" | "dark", MonacoThemeDefinition> = {
  light: {
    base: "vs",
    inherit: true,
    // #b30000 on the light card is about 7.2:1.
    // The stock numbers (4.48:1) and grays (3.84:1) are too faint there as well.
    rules: [
      { token: "attribute.name", foreground: "B30000" },
      { token: "number", foreground: "077A50" },
      { token: "annotation", foreground: "6B6B6B" },
      { token: "metatag.html", foreground: "6B6B6B" },
      { token: "metatag.xml", foreground: "6B6B6B" },
    ],
    colors: editorColors({ theme: "light" }),
  },
  dark: {
    base: "vs-dark",
    inherit: true,
    // Stock colors below 4.5:1 on the dark card, made lighter in the same hue.
    rules: [
      { token: "comment", foreground: "7FA96A" },
      { token: "regexp", foreground: "C586C0" },
      { token: "variable.predefined", foreground: "8FA8E0" },
      { token: "delimiter.html", foreground: "9A9A9A" },
      { token: "delimiter.xml", foreground: "9A9A9A" },
    ],
    colors: editorColors({ theme: "dark" }),
  },
};

/**
 * Color used for the `{{ }}` / `$VAR` decoration in each Monaco theme.
 * - vs-dark uses #9cdcfe (the VS Code dark "variable" token).
 * - vs (light) uses #0070c1 (the VS Code light "variable.other" token).
 */
export const VARIABLE_TOKEN_COLOR: Record<"light" | "dark", string> = {
  light: "#0070c1",
  dark: "#9cdcfe",
};

/**
 * Monaco font stack: Atkinson Hyperlegible Mono (self-hosted by the host app,
 * see `src/fonts.css`), falling back to the platform monospace stack. Monaco
 * measures glyph widths itself, so it needs the literal family list rather
 * than the `--font-mono` CSS variable.
 */
export const MONACO_FONT_FAMILY =
  '"Atkinson Hyperlegible Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
