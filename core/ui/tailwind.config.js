import tailwindcssAnimate from "tailwindcss-animate";
import containerQueries from "@tailwindcss/container-queries";
import porcelainPreset from "./tailwind-preset.js";

/**
 * Storybook build for `@checkstack/ui`. The theme mapping is the shared
 * Porcelain preset (`./tailwind-preset.js`), the same one the app uses via
 * `@checkstack/frontend/tailwind-preset`.
 *
 * @type {import('tailwindcss').Config}
 */
export default {
  presets: [porcelainPreset],
  content: [
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
    "./stories/**/*.{js,ts,jsx,tsx,mdx}",
    "./.storybook/**/*.{js,ts,jsx,tsx,mdx,html}",
    // Feature packages ship stories (see .storybook/main.ts); their classes must be generated too.
    "../*-frontend/{src,stories}/**/*.{js,ts,jsx,tsx}",
    "../../plugins/*-frontend/{src,stories}/**/*.{js,ts,jsx,tsx}",
  ],
  plugins: [tailwindcssAnimate, containerQueries],
};
