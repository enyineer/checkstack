#!/usr/bin/env bun
/**
 * Welcome-tour guard (CI). Fails when a listed IA route belongs to no tour
 * chapter and has no reasoned exemption, when a chapter step names a page or
 * `data-tour` anchor that does not exist, or when an anchor in source is used
 * by no chapter. Runs next to `check:ia`.
 *
 * Exit 0 = clean, 1 = gaps found (or a plugin could not be imported).
 * Run: `bun run check:tour`.
 */
import { Glob } from "bun";
import { auditTour, extractSourceAnchors } from "./check-tour.logic.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";

async function scanSourceAnchors(): Promise<string[]> {
  const anchors = new Set<string>();
  for (const pattern of [
    "core/*/src/**/*.{ts,tsx}",
    "plugins/*/src/**/*.{ts,tsx}",
  ]) {
    for await (const file of new Glob(pattern).scan(".")) {
      if (/\.(test|stories)\.tsx?$/.test(file)) continue;
      // The tour's own helpers mention the attribute in docs and examples.
      const ownHelper =
        (file.startsWith("core/tips-common/") ||
          file.startsWith("core/tips-frontend/")) &&
        !file.includes("/tour/TourHighlight");
      if (ownHelper) continue;
      const source = await Bun.file(file).text();
      for (const anchor of extractSourceAnchors({ source })) anchors.add(anchor);
    }
  }
  return [...anchors].toSorted();
}

async function main(): Promise<void> {
  const { plugins, errors } = await loadFrontendPlugins();
  if (errors.length > 0) {
    console.error("❌ Could not import some plugins (cannot audit them):");
    for (const error of errors) console.error(`   - ${error}`);
    process.exit(1);
  }
  const gaps = auditTour({
    plugins,
    sourceAnchors: await scanSourceAnchors(),
  });
  if (gaps.length === 0) {
    console.log("✓ Every listed route is in a tour chapter or exempted, and every anchor exists.");
    return;
  }
  console.error(`❌ Found ${gaps.length} welcome-tour gap(s):`);
  for (const gap of gaps) console.error(`   - [${gap.kind}] ${gap.message}`);
  process.exit(1);
}

await main();
