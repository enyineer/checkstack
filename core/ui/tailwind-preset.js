/**
 * Porcelain Tailwind theme (no plugins, no content): the ONE mapping from
 * Tailwind utility names to the `@checkstack/ui` CSS variables. Colour VALUES
 * live in `src/tokens/porcelain.ts` (rendered into `src/themes.css`); this file
 * only names them.
 *
 * Consumed by `@checkstack/ui`'s own Storybook config and re-exported (with
 * `tailwindcss-animate` + container queries added) as the public
 * `@checkstack/frontend/tailwind-preset`, so the app, the dev server and
 * third-party plugins all share it.
 *
 * Porcelain rules encoded here:
 * - radius 4px controls (`rounded`, `rounded-md`), 6px cards (`rounded-lg` and
 *   larger are clamped to 6px), 0 for glyphs;
 * - borders, not shadows: resting shadows (`shadow-sm`, `shadow`, `shadow-md`)
 *   render nothing; floating layers (`shadow-lg` and up) share one shadow;
 * - Atkinson Hyperlegible Next / Mono, a compact type scale, and `semibold`
 *   mapped to 700 because Atkinson has no 600 face.
 *
 * @type {import('tailwindcss').Config}
 */
const hsl = (name) => `hsl(var(--${name}))`;

const statusColor = (name) => ({
  DEFAULT: hsl(`status-${name}`),
  text: hsl(`status-${name}-text`),
  foreground: hsl(`status-${name}-foreground`),
});

export default {
  darkMode: ["class"],
  theme: {
    extend: {
      colors: {
        // Porcelain vocabulary.
        ground: hsl("ground"),
        inset: hsl("inset"),
        ink: {
          DEFAULT: hsl("ink"),
          muted: hsl("muted-ink"),
          contrast: hsl("ink-contrast"),
        },
        link: hsl("link"),
        // The modal backdrop; the token carries its own alpha.
        scrim: "var(--scrim)",
        selection: hsl("selection"),
        hover: hsl("hover"),
        border: {
          DEFAULT: hsl("border"),
          strong: hsl("border-strong"),
        },
        input: hsl("input"),
        ring: hsl("ring"),

        // Legacy names (re-pointed at Porcelain values in themes.css).
        background: hsl("background"),
        foreground: hsl("foreground"),
        primary: {
          DEFAULT: hsl("primary"),
          foreground: hsl("primary-foreground"),
        },
        secondary: {
          DEFAULT: hsl("secondary"),
          foreground: hsl("secondary-foreground"),
        },
        destructive: {
          DEFAULT: hsl("destructive"),
          foreground: hsl("destructive-foreground"),
        },
        muted: {
          DEFAULT: hsl("muted"),
          foreground: hsl("muted-foreground"),
        },
        accent: {
          DEFAULT: hsl("accent"),
          foreground: hsl("accent-foreground"),
        },
        popover: {
          DEFAULT: hsl("popover"),
          foreground: hsl("popover-foreground"),
        },
        card: {
          DEFAULT: hsl("card"),
          foreground: hsl("card-foreground"),
        },
        chart: {
          1: hsl("chart-1"),
          2: hsl("chart-2"),
          3: hsl("chart-3"),
          4: hsl("chart-4"),
          5: hsl("chart-5"),
          6: hsl("chart-6"),
          7: hsl("chart-7"),
          8: hsl("chart-8"),
          9: hsl("chart-9"),
          10: hsl("chart-10"),
          other: hsl("chart-other"),
        },
        success: {
          DEFAULT: hsl("success"),
          foreground: hsl("success-foreground"),
        },
        warning: {
          DEFAULT: hsl("warning"),
          foreground: hsl("warning-foreground"),
        },
        info: {
          DEFAULT: hsl("info"),
          foreground: hsl("info-foreground"),
        },
        surface: {
          DEFAULT: hsl("surface"),
          foreground: hsl("surface-foreground"),
          inset: hsl("surface-inset"),
        },
        status: {
          up: { ...statusColor("up"), quiet: hsl("status-up-quiet") },
          degraded: statusColor("degraded"),
          down: statusColor("down"),
          maintenance: statusColor("maintenance"),
          nodata: statusColor("nodata"),
          neutral: statusColor("neutral"),
          paused: { quiet: hsl("status-paused-quiet") },
          // Legacy aliases (one release).
          ok: {
            DEFAULT: hsl("status-ok"),
            foreground: hsl("status-ok-foreground"),
          },
          warn: {
            DEFAULT: hsl("status-warn"),
            foreground: hsl("status-warn-foreground"),
          },
          unknown: {
            DEFAULT: hsl("status-unknown"),
            foreground: hsl("status-unknown-foreground"),
          },
          info: {
            DEFAULT: hsl("status-info"),
            foreground: hsl("status-info-foreground"),
          },
        },
        "grid-line": hsl("grid-line"),
        skeleton: hsl("skeleton"),
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        xs: ["12px", { lineHeight: "16px" }],
        sm: ["13px", { lineHeight: "18px" }],
        base: ["14px", { lineHeight: "20px" }],
        lg: ["16px", { lineHeight: "22px" }],
        xl: ["20px", { lineHeight: "26px" }],
        "2xl": ["26px", { lineHeight: "32px" }],
        "3xl": ["26px", { lineHeight: "32px" }],
        kpi: ["40px", { lineHeight: "44px" }],
        wall: ["64px", { lineHeight: "68px" }],
      },
      fontWeight: {
        semibold: "700",
      },
      borderRadius: {
        none: "0",
        sm: "2px",
        DEFAULT: "var(--radius-control)",
        md: "var(--radius-control)",
        lg: "var(--radius-card)",
        xl: "var(--radius-card)",
        "2xl": "var(--radius-card)",
        "3xl": "var(--radius-card)",
      },
      boxShadow: {
        sm: "none",
        DEFAULT: "none",
        md: "none",
        inner: "none",
        lg: "var(--shadow-float)",
        xl: "var(--shadow-float)",
        "2xl": "var(--shadow-float)",
        float: "var(--shadow-float)",
      },
    },
  },
};
