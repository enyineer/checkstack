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
 * (4.5:1). These themes inherit everything from the built-in one and only
 * replace the failing token colours. They are defined with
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

export const MONACO_A11Y_THEMES: Record<"light" | "dark", MonacoThemeDefinition> = {
  light: {
    base: "vs",
    inherit: true,
    // #b30000 on #fffffe is about 7.4:1.
    rules: [{ token: "attribute.name", foreground: "B30000" }],
    colors: {},
  },
  dark: {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {},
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
