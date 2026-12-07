#!/usr/bin/env bun
/**
 * Porcelain style budget (CI ratchet). Counts `checkstack/porcelain-visual-rules`
 * violations per workspace package and compares them with the checked-in
 * ceiling in `scripts/style-budget.json`.
 *
 * - Exit 1 when any package's count is above its ceiling (or a package with no
 *   ceiling gains violations).
 * - Prints a "can lower" hint when a package dropped below its ceiling.
 *
 * The rule itself runs at `warn` in `eslint.config.mjs` while the repo-wide
 * sweep reduces the backlog; this budget is the gate that stops it growing.
 *
 * Usage:
 *   bun run check:style-budget                      # check
 *   bun run check:style-budget --update             # lower the ceilings to the current counts
 *   bun run check:style-budget --update --allow-increase  # deliberately raise a ceiling (reviewed)
 *
 * The lint pass uses a minimal flat config (TS parser + this one rule) over the
 * same files the monorepo config applies the rule to, so it is fast and
 * independent of every other rule. `eslint-disable` comments for the rule are
 * honoured, exactly as in `bun run lint`.
 */

import path from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { porcelainVisualRules } from "@checkstack/eslint-plugin/rules/porcelain-visual-rules";
import {
  STYLE_BUDGET_RULE_ID,
  compareBudget,
  countViolationsByPackage,
  formatComparison,
  planUpdate,
  styleBudgetSchema,
  type PackageCounts,
} from "./check-style-budget.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const BUDGET_PATH = path.join(ROOT, "scripts", "style-budget.json");

/** Same scope as the `checkstack/porcelain-visual-rules` block in eslint.config.mjs. */
export const STYLE_BUDGET_FILES = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
  "core/ui/src/**/*.{ts,tsx}",
];

const IGNORES = [
  "**/node_modules/**",
  "**/dist/**",
  "**/.tsbuild/**",
  "**/*.test.ts",
  "**/*.test.tsx",
  "core/ui/stories/**",
];

async function lintCounts(): Promise<PackageCounts> {
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    // Unknown-rule disable directives (react-hooks/..., unicorn/...) are
    // irrelevant here; never fail on them.
    overrideConfig: [
      { ignores: IGNORES },
      {
        files: ["**/*.{ts,tsx}"],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        linterOptions: { reportUnusedDisableDirectives: "off" },
        plugins: {
          checkstack: { rules: { "porcelain-visual-rules": porcelainVisualRules } },
        },
        rules: { [STYLE_BUDGET_RULE_ID]: "warn" },
      },
    ],
    errorOnUnmatchedPattern: false,
  });
  const results = await eslint.lintFiles(STYLE_BUDGET_FILES);
  return countViolationsByPackage({ results, rootDir: ROOT });
}

async function readBaseline(): Promise<PackageCounts> {
  const file = Bun.file(BUDGET_PATH);
  if (!(await file.exists())) return {};
  return styleBudgetSchema.parse(await file.json()).packages;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const update = args.has("--update");
  const allowIncrease = args.has("--allow-increase");

  const [current, baseline] = await Promise.all([lintCounts(), readBaseline()]);

  if (update) {
    const plan = planUpdate({ baseline, current, allowIncrease });
    if (!plan.ok) {
      console.error(
        "✗ Refusing to RAISE the style budget without --allow-increase:",
      );
      for (const delta of plan.increased) {
        console.error(`  - ${delta.pkg}: ${delta.baseline} -> ${delta.current}`);
      }
      process.exit(1);
    }
    await Bun.write(BUDGET_PATH, `${JSON.stringify(plan.budget, undefined, 2)}\n`);
    console.log(
      `✓ Wrote ${path.relative(ROOT, BUDGET_PATH)} (${plan.budget.total} violations across ${Object.keys(plan.budget.packages).length} packages).`,
    );
    return;
  }

  const comparison = compareBudget({ baseline, current });
  const lines = formatComparison({ comparison });
  const log = comparison.increased.length > 0 ? console.error : console.log;
  for (const line of lines) log(line);
  if (comparison.increased.length > 0) process.exit(1);
}

if (import.meta.main) {
  await main();
}
