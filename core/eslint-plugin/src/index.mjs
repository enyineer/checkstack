/**
 * @checkstack/eslint-plugin
 *
 * Published ESLint rules for Checkstack plugin authors. Register it under the
 * `checkstack` namespace so rule ids read `checkstack/<rule>`:
 *
 *   import checkstack from "@checkstack/eslint-plugin";
 *   export default [checkstack.configs.recommended];
 */

import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { porcelainVisualRules } from "./rules/porcelain-visual-rules.mjs";

/** @type {{ name: string, version: string }} */
const { name, version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

/** @type {Record<string, import("eslint").Rule.RuleModule>} */
export const rules = {
  "porcelain-visual-rules": porcelainVisualRules,
};

/**
 * @type {import("eslint").ESLint.Plugin & {
 *   meta: { name: string, version: string },
 *   rules: Record<string, import("eslint").Rule.RuleModule>,
 *   configs: { recommended: import("eslint").Linter.Config & { plugins: Record<string, import("eslint").ESLint.Plugin> } },
 * }}
 */
const plugin = {
  meta: { name, version },
  rules,
  // Filled in below: the preset references the plugin object itself.
  configs: /** @type {never} */ ({}),
};

/**
 * Flat config preset: the Porcelain visual rules as errors on frontend source.
 * Spread it into your `eslint.config.mjs`; narrow `files` if your layout
 * differs.
 */
plugin.configs.recommended = {
  name: "@checkstack/eslint-plugin/recommended",
  files: ["**/*.{js,jsx,ts,tsx,mjs,mts}"],
  ignores: ["**/*.stories.*", "**/*.test.*"],
  plugins: { checkstack: plugin },
  rules: {
    "checkstack/porcelain-visual-rules": "error",
  },
};

export default plugin;
