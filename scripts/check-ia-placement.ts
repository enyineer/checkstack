#!/usr/bin/env bun
/**
 * IA placement guard (CI). Fails when a frontend route breaks the IA contract:
 * no `ia` placement, an unknown parent (a plugin cannot add a level-1 node), a
 * parent cycle, two routes on one path, a legacy path that shadows a live
 * page or is claimed twice, a mount outside `RESERVED_MOUNTS`, a `/config`
 * page, a label that is not sentence case, or a nav icon on an unlisted route.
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
import {
  isSettingsPageDescriptor,
  type SettingsPageDescriptor,
} from "../core/common/src/settings.ts";

const SETTINGS_FILES = new Bun.Glob("{core,plugins}/*-common/src/settings.ts");

async function loadSettingsPages(): Promise<SettingsPageDescriptor[]> {
  const pages: SettingsPageDescriptor[] = [];
  for await (const file of SETTINGS_FILES.scan(".")) {
    const mod = (await import(`../${file}`)) as Record<string, unknown>;
    for (const exported of Object.values(mod)) {
      if (isSettingsPageDescriptor(exported)) pages.push(exported);
    }
  }
  return pages;
}

/**
 * Routes allowed to keep a `config` path segment until their page is merged
 * into its working view (Porcelain plan task 02 T8). Now empty: the last one
 * (`catalog.config`) folded into the Systems landing. The list only shrinks:
 * do NOT add a new route here - give a new page a real noun instead.
 */
const CONFIG_PATH_ALLOWLIST: readonly string[] = [];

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

  const gaps = auditIaPlacement({
    plugins,
    configPathAllowlist: CONFIG_PATH_ALLOWLIST,
    settingsPages: await loadSettingsPages(),
  });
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
