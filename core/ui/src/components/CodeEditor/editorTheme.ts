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
