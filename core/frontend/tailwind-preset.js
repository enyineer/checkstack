import tailwindcssAnimate from "tailwindcss-animate";
import containerQueries from "@tailwindcss/container-queries";
import porcelainPreset from "@checkstack/ui/tailwind-preset";

/**
 * Shared Checkstack Tailwind preset: the Porcelain theme from
 * `@checkstack/ui/tailwind-preset` (colour names mapped to the CSS variables,
 * radius, shadow, font and type-scale overrides) plus the
 * `tailwindcss-animate` and container-query plugins. Deliberately carries NO
 * `content` - a preset must not, so each consumer (the frontend app, the
 * standalone dev server, a plugin author's own Tailwind setup) supplies its
 * own content globs.
 *
 * Exported as a public subpath (`@checkstack/frontend/tailwind-preset`) so
 * the standalone dev server can build the dev shell with the platform theme
 * WITHOUT reaching into frontend internals, and so plugin authors can
 * `presets: [require("@checkstack/frontend/tailwind-preset")]` in their own
 * config. The plugins resolve from `@checkstack/frontend`'s own (runtime)
 * dependency scope, so this loads correctly from a published install.
 *
 * @type {import('tailwindcss').Config}
 */
export default {
  ...porcelainPreset,
  // container-queries: dashboard widgets adapt to their cell (`@container`,
  // `@md:...`), not the viewport.
  plugins: [tailwindcssAnimate, containerQueries],
};
