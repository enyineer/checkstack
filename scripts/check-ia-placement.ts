#!/usr/bin/env bun
/**
 * IA placement guard (CI). Fails when a frontend route breaks the IA contract:
 * no `ia` placement, an unknown parent (a plugin cannot add a level-1 node), a
 * parent cycle, two routes on one path, a legacy path that shadows a live
 * page or is claimed twice, a mount outside the default and the reserved nouns, a `/config`
 * page, a label that is not sentence case, a nav icon on an unlisted route, or
 * a hand-written listed route under a settings node (use defineSettingsPage).
 * See `.claude/rules/ia-placement.md`.
 *
 * Exit 0 = clean, 1 = gaps found (or a plugin could not be imported).
 * Run: `bun run check:ia`.
 */

// Root scripts import workspace code via relative SOURCE paths (there is no
// `@checkstack/*` symlink at the repo root) - see scripts/generate-sdk.ts.
import {
  auditIaPlacement,
  type IaGap,
} from "../core/frontend-api/src/ia-audit.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";

function printGaps(gaps: IaGap[]): void {
  const byPlugin = new Map<string, IaGap[]>();
  for (const gap of gaps) {
    const list = byPlugin.get(gap.pluginId) ?? [];
    list.push(gap);
    byPlugin.set(gap.pluginId, list);
  }
  for (const [pluginId, list] of [...byPlugin].toSorted()) {
    console.error(`\n  ${pluginId}:`);
    for (const gap of list) console.error(`    - [${gap.kind}] ${gap.message}`);
  }
}

async function main(): Promise<void> {
  const { plugins, errors } = await loadFrontendPlugins();
  if (errors.length > 0) {
    console.error("❌ Could not import some plugins (cannot audit them):");
    for (const error of errors) console.error(`   - ${error}`);
    process.exit(1);
  }

  const gaps = auditIaPlacement({ plugins });
  const routeCount = plugins.reduce(
    (sum, plugin) => sum + (plugin.routes?.length ?? 0),
    0,
  );

  if (gaps.length === 0) {
    console.log(
      `✓ IA placement is consistent (${plugins.length} plugins, ${routeCount} routes, no gaps).`,
    );
    return;
  }

  console.error(
    `❌ Found ${gaps.length} IA placement gap(s) (see .claude/rules/ia-placement.md):`,
  );
  printGaps(gaps);
  process.exit(1);
}

await main();
