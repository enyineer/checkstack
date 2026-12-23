import { blendHex, hexToHslTriple } from "./color";

/**
 * Porcelain design tokens: the ONE place the colour values live.
 *
 * - `themes.css` carries a generated block (between the
 *   `BEGIN GENERATED PORCELAIN TOKENS` markers) rendered from this module by
 *   `bun run --filter '@checkstack/ui' generate:tokens`; a unit test fails when
 *   the block drifts from these values.
 * - `porcelain.contrast.test.ts` asserts the WCAG ratios on these exact hexes.
 *
 * Rules the values encode (see the theming docs page):
 * - cobalt (`link`) is ONLY for links, the focus ring and selection;
 * - `ink` is the text colour AND the one filled button per view;
 * - every status has a graphic value (glyph / tick fill, needs 3:1) and a
 *   `-text` value (words, needs 4.5:1);
 * - `border` is decorative only; `border-strong` reaches 3:1 on every surface
 *   (`themes.contrast.test.ts`); form controls use `input` (also 3:1, 1.4.11).
 */

export type PorcelainTheme = "light" | "dark";

export interface PorcelainPalette {
  /** Page background. */
  ground: string;
  /** Cards, panels, popovers: every opaque container. */
  surface: string;
  /** Wells, table headers, hover. */
  inset: string;
  /** Text, and the one filled button. */
  ink: string;
  /** Text on an ink fill. */
  inkContrast: string;
  /** Secondary text. */
  muted: string;
  /** Decorative separators only. */
  border: string;
  /** Decorative emphasis only. */
  borderStrong: string;
  /** Form-control borders (3:1). */
  input: string;
  /** Cobalt: links, focus ring, selection. */
  link: string;
  up: string;
  upText: string;
  upForeground: string;
  degraded: string;
  degradedText: string;
  degradedForeground: string;
  down: string;
  downText: string;
  downForeground: string;
  maintenance: string;
  maintenanceText: string;
  maintenanceForeground: string;
  /** Heartbeat `up` tick: calmer than `up`, still 3:1 without opacity. */
  upQuiet: string;
  /** Heartbeat `paused` dash: a solid grey, 3:1 without opacity. */
  pausedQuiet: string;
  /** Loading placeholders: at least 1.3:1 on every surface. */
  skeleton: string;
  /**
   * The "Other" slice / series: a neutral grey, always drawn with a hatch so it
   * is never mistaken for a named series.
   */
  chartOther: string;
  /**
   * Categorical chart series, see `chart-palette.ts` for the order they are
   * assigned in. Slots 1-9 are hues: blue, pink, sky, brown, slate blue,
   * olive, rose, wine, periwinkle; slot 10 is the ink. Every hue keeps its family
   * in both themes. `chart-palette.test.ts` measures them: any two differ in
   * normal vision and with protanopia, deuteranopia and tritanopia.
   */
  chart: readonly [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  /** Alpha of cobalt painted over `surface` for the solid selection tint. */
  selectionAlpha: number;
  /** The one floating-layer shadow (menus, dialogs, drawers). */
  shadowFloat: string;
  /**
   * The modal backdrop, alpha included. Always a dark veil: deriving it from
   * `ink` turned it near-white in dark mode, because ink is light there.
   */
  scrim: string;
}

export const porcelainTokens: Record<PorcelainTheme, PorcelainPalette> = {
  light: {
    ground: "#F3F3EF",
    surface: "#FCFCFA",
    inset: "#ECECE6",
    ink: "#17191C",
    inkContrast: "#FCFCFA",
    muted: "#575C64",
    border: "#DCDCD4",
    borderStrong: "#87887F",
    input: "#7D7F78",
    link: "#24409E",
    up: "#1E7A55",
    upText: "#1B7050",
    upForeground: "#FCFCFA",
    degraded: "#B56A00",
    degradedText: "#9A5A00",
    degradedForeground: "#17191C",
    down: "#C42A1C",
    downText: "#C42A1C",
    downForeground: "#FCFCFA",
    maintenance: "#7A7F87",
    maintenanceText: "#666B73",
    maintenanceForeground: "#17191C",
    upQuiet: "#4A9476",
    pausedQuiet: "#80848A",
    skeleton: "#CECEC6",
    chartOther: "#82847F",
    chart: [
      "#3245BB",
      "#B32F7F",
      "#3E94C0",
      "#834D01",
      "#626CAF",
      "#848C22",
      "#CF6D84",
      "#91104D",
      "#8E78F8",
      "#17191C",
    ],
    selectionAlpha: 0.12,
    shadowFloat:
      "0 1px 2px rgb(23 25 28 / 0.06), 0 8px 24px -8px rgb(23 25 28 / 0.18)",
    scrim: "rgb(23 25 28 / 0.4)",
  },
  dark: {
    ground: "#121416",
    surface: "#1A1D20",
    inset: "#22262A",
    ink: "#E8E9E6",
    inkContrast: "#17191C",
    muted: "#9EA3AB",
    border: "#2E3338",
    borderStrong: "#6A7077",
    input: "#7A8189",
    link: "#93A6F2",
    up: "#44C08A",
    upText: "#44C08A",
    upForeground: "#121416",
    degraded: "#E6A73E",
    degradedText: "#E6A73E",
    degradedForeground: "#121416",
    down: "#FF6F61",
    downText: "#FF6F61",
    downForeground: "#121416",
    maintenance: "#8A9099",
    maintenanceText: "#8A9099",
    maintenanceForeground: "#121416",
    upQuiet: "#378F6A",
    pausedQuiet: "#767B81",
    skeleton: "#363B41",
    chartOther: "#7E8389",
    chart: [
      "#4376EB",
      "#C53B80",
      "#14ADD3",
      "#9B6425",
      "#8E8CFF",
      "#7A9F2E",
      "#C16E79",
      "#EB64B0",
      "#696AAE",
      "#E8E9E6",
    ],
    selectionAlpha: 0.18,
    shadowFloat:
      "0 1px 2px rgb(0 0 0 / 0.3), 0 8px 24px -8px rgb(0 0 0 / 0.55)",
    scrim: "rgb(0 0 0 / 0.6)",
  },
};

/** A CSS custom property: a hex colour (rendered as an HSL triple) or raw. */
export type TokenValue =
  | { kind: "color"; hex: string }
  | { kind: "raw"; value: string };

export interface TokenEntry {
  name: string;
  value: TokenValue;
  /** One-line note rendered as a CSS comment (aliases, intent). */
  note?: string;
}

const color = (hex: string): TokenValue => ({ kind: "color", hex });

/**
 * The full custom-property list for one theme: the Porcelain names first,
 * then the legacy names re-pointed at them so every existing utility class
 * (`bg-card`, `text-muted-foreground`, `text-success`, `bg-primary`, ...)
 * repaints without a codemod.
 */
export function porcelainCssVariables({
  theme,
}: {
  theme: PorcelainTheme;
}): TokenEntry[] {
  const p = porcelainTokens[theme];
  const selection = blendHex({
    top: p.link,
    bottom: p.surface,
    alpha: p.selectionAlpha,
  });
  return [
    // Porcelain vocabulary.
    { name: "ground", value: color(p.ground), note: "page" },
    { name: "surface", value: color(p.surface), note: "cards, panels" },
    { name: "inset", value: color(p.inset), note: "wells, table headers" },
    { name: "ink", value: color(p.ink), note: "text, the filled button" },
    { name: "ink-contrast", value: color(p.inkContrast) },
    { name: "muted-ink", value: color(p.muted), note: "secondary text" },
    { name: "border", value: color(p.border), note: "decorative only" },
    { name: "border-strong", value: color(p.borderStrong) },
    { name: "input", value: color(p.input), note: "control borders, 3:1" },
    { name: "link", value: color(p.link), note: "cobalt: links/focus/selection" },
    { name: "selection", value: color(selection) },
    { name: "hover", value: color(p.inset) },
    { name: "status-up", value: color(p.up) },
    { name: "status-up-text", value: color(p.upText) },
    { name: "status-up-foreground", value: color(p.upForeground) },
    { name: "status-up-quiet", value: color(p.upQuiet), note: "heartbeat tick" },
    { name: "status-paused-quiet", value: color(p.pausedQuiet) },
    { name: "status-degraded", value: color(p.degraded) },
    { name: "status-degraded-text", value: color(p.degradedText) },
    { name: "status-degraded-foreground", value: color(p.degradedForeground) },
    { name: "status-down", value: color(p.down) },
    { name: "status-down-text", value: color(p.downText) },
    { name: "status-down-foreground", value: color(p.downForeground) },
    { name: "status-maintenance", value: color(p.maintenance) },
    { name: "status-maintenance-text", value: color(p.maintenanceText) },
    {
      name: "status-maintenance-foreground",
      value: color(p.maintenanceForeground),
    },
    { name: "status-nodata", value: color(p.muted) },
    { name: "status-nodata-text", value: color(p.muted) },
    { name: "status-nodata-foreground", value: color(p.surface) },
    { name: "status-neutral", value: color(p.muted) },
    { name: "status-neutral-text", value: color(p.muted) },
    { name: "status-neutral-foreground", value: color(p.surface) },
    ...p.chart.map(
      (hex, i): TokenEntry => ({ name: `chart-${i + 1}`, value: color(hex) }),
    ),
    { name: "chart-other", value: color(p.chartOther), note: "always hatched" },
    { name: "skeleton", value: color(p.skeleton), note: "loading blocks" },
    { name: "shadow-float", value: { kind: "raw", value: p.shadowFloat } },
    { name: "scrim", value: { kind: "raw", value: p.scrim } },

    // Legacy names, re-pointed (kept so plugins restyle for free).
    { name: "background", value: color(p.ground), note: "= ground" },
    { name: "foreground", value: color(p.ink), note: "= ink" },
    { name: "card", value: color(p.surface), note: "= surface" },
    { name: "card-foreground", value: color(p.ink) },
    { name: "popover", value: color(p.surface), note: "= surface" },
    { name: "popover-foreground", value: color(p.ink) },
    { name: "surface-foreground", value: color(p.ink) },
    { name: "surface-inset", value: color(p.inset), note: "= inset" },
    { name: "primary", value: color(p.ink), note: "= ink (no longer violet)" },
    { name: "primary-foreground", value: color(p.inkContrast) },
    { name: "secondary", value: color(p.inset), note: "= inset" },
    { name: "secondary-foreground", value: color(p.ink) },
    { name: "muted", value: color(p.inset), note: "= inset (a background)" },
    { name: "muted-foreground", value: color(p.muted), note: "= muted-ink" },
    { name: "accent", value: color(p.inset), note: "neutral hover, not cobalt" },
    { name: "accent-foreground", value: color(p.ink) },
    { name: "ring", value: color(p.link), note: "= link" },
    { name: "grid-line", value: color(p.border), note: "= border" },
    { name: "destructive", value: color(p.downText), note: "= status-down" },
    { name: "destructive-foreground", value: color(p.downForeground) },
    { name: "success", value: color(p.upText), note: "= status-up-text" },
    { name: "success-foreground", value: color(p.upForeground) },
    { name: "warning", value: color(p.degradedText), note: "= degraded-text" },
    { name: "warning-foreground", value: color(p.degradedForeground) },
    { name: "info", value: color(p.muted), note: "= neutral (never blue)" },
    { name: "info-foreground", value: color(p.surface) },
    { name: "status-ok", value: color(p.upText), note: "= status-up-text" },
    { name: "status-ok-foreground", value: color(p.upForeground) },
    { name: "status-warn", value: color(p.degradedText) },
    { name: "status-warn-foreground", value: color(p.degradedForeground) },
    { name: "status-unknown", value: color(p.muted), note: "= nodata" },
    { name: "status-unknown-foreground", value: color(p.surface) },
    { name: "status-info", value: color(p.muted), note: "= neutral" },
    { name: "status-info-foreground", value: color(p.surface) },
  ];
}

export const GENERATED_BEGIN =
  "/* BEGIN GENERATED PORCELAIN TOKENS (core/ui/src/tokens/porcelain.ts) */";
export const GENERATED_END = "/* END GENERATED PORCELAIN TOKENS */";

function renderBlock({
  selector,
  theme,
}: {
  selector: string;
  theme: PorcelainTheme;
}): string {
  const lines = porcelainCssVariables({ theme }).map((entry) => {
    const value =
      entry.value.kind === "color"
        ? hexToHslTriple({ hex: entry.value.hex })
        : entry.value.value;
    const hexNote =
      entry.value.kind === "color" ? ` ${entry.value.hex}` : "";
    const note = entry.note ? ` ${entry.note}` : "";
    const comment =
      hexNote || note ? ` /*${hexNote}${note ? `,${note}` : ""} */` : "";
    return `    --${entry.name}: ${value};${comment}`;
  });
  return [
    `  ${selector} {`,
    `    color-scheme: ${theme};`,
    ...lines,
    "  }",
  ].join("\n");
}

/**
 * Render the generated token block that sits inside `@layer base` in
 * `themes.css`. Light tokens apply globally (`:root`), dark under `.dark`.
 */
export function renderPorcelainCss(): string {
  return [
    GENERATED_BEGIN,
    "  /* Do not edit by hand: run `bun run --filter '@checkstack/ui' generate:tokens`. */",
    renderBlock({ selector: ":root", theme: "light" }),
    "",
    renderBlock({ selector: ".dark", theme: "dark" }),
    `  ${GENERATED_END}`,
  ].join("\n");
}

/**
 * Replace the generated region of a `themes.css` source with a fresh render.
 * Throws when the markers are missing so a broken file never silently passes.
 */
export function replaceGeneratedRegion({ css }: { css: string }): string {
  const start = css.indexOf(GENERATED_BEGIN);
  const endMarker = css.indexOf(GENERATED_END);
  if (start === -1 || endMarker === -1 || endMarker < start) {
    throw new Error("themes.css is missing the generated-token markers");
  }
  const end = endMarker + GENERATED_END.length;
  return css.slice(0, start) + renderPorcelainCss().trimStart() + css.slice(end);
}

/** The generated region currently in a `themes.css` source. */
export function extractGeneratedRegion({ css }: { css: string }): string {
  const start = css.indexOf(GENERATED_BEGIN);
  const endMarker = css.indexOf(GENERATED_END);
  if (start === -1 || endMarker === -1) return "";
  return css.slice(start, endMarker + GENERATED_END.length);
}
