#!/usr/bin/env bun
/**
 * RLAC drift guard (CI). Fails when a frontend management surface drifts from the
 * backend authorization contract: a route/nav gated on a `manage` rule whose
 * resource type the backend team-scopes MUST declare a matching
 * `manageCapability`, or a team-scoped user (team grant, no global rule) silently
 * sees no surface. See `.claude/rules/rlac.md`.
 *
 * How it stays authoritative:
 *   1. Derive the set of TEAM-SCOPABLE resource types from every `*-common`
 *      contract's `instanceAccess`, using the SAME `qualifyResourceType({ pluginId,
 *      resource })` the RPC middleware (core/backend-api/src/rpc.ts) uses to
 *      key grants - so a type is "team-scopable" here iff the middleware writes
 *      grants for it. `{ global: true }` is excluded (the deliberate
 *      "not team-scoped" marker); `parent.resourceType` names the parent.
 *   2. Import every `*-frontend` plugin descriptor and run the pure
 *      `auditManageCapabilities` (core/frontend-api) against that set.
 *
 * Exit 0 = clean, 1 = gaps found (or a plugin/contract could not be imported).
 * Run: `bun run check:manage-capabilities`.
 */

// Root scripts import workspace code via relative SOURCE paths (there is no
// `@checkstack/*` symlink at the repo root) - see scripts/generate-sdk.ts.
import {
  type ContributedSettingsSection,
  type SettingsPageDescriptor,
} from "../core/common/src/index.ts";
import {
  auditSettingsCapabilities,
  auditSettingsChangeGates,
  isContributedSettingsSection,
  isSettingsPageDescriptor,
} from "../core/common/src/settings.ts";
import {
  deriveTeamScopableTypes as deriveTypes,
  type LoadedModule,
} from "../core/scripts/src/doctor/contracts.ts";
import { auditManageCapabilities } from "../core/frontend-api/src/manage-capability-audit.ts";
import { auditSettingsTreeRoutes } from "../core/frontend-api/src/settings-tree-audit.ts";
import { loadFrontendPlugins, scanFiles } from "./lib/load-frontend-plugins.ts";

const CONTRACT_GLOBS = [
  "core/*-common/src/rpc-contract.ts",
  "plugins/*-common/src/rpc-contract.ts",
];

/** Settings descriptors (T3): `defineSettingsPage` exports of `*-common`. */
const SETTINGS_GLOBS = [
  "core/*-common/src/settings.ts",
  "plugins/*-common/src/settings.ts",
];

async function loadSettingsPages(): Promise<{
  pages: SettingsPageDescriptor[];
  contributions: ContributedSettingsSection[];
  errors: string[];
}> {
  const pages: SettingsPageDescriptor[] = [];
  const contributions: ContributedSettingsSection[] = [];
  const errors: string[] = [];
  for (const file of await scanFiles(SETTINGS_GLOBS)) {
    try {
      const mod = (await import(`../${file}`)) as Record<string, unknown>;
      for (const exported of Object.values(mod)) {
        if (isSettingsPageDescriptor(exported)) pages.push(exported);
        else if (isContributedSettingsSection(exported)) {
          contributions.push(exported);
        }
      }
    } catch (error) {
      errors.push(`${file}: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  return { pages, contributions, errors };
}

async function deriveTeamScopableTypes(): Promise<{
  types: Set<string>;
  errors: string[];
}> {
  const modules: LoadedModule[] = [];
  const errors: string[] = [];
  for (const file of await scanFiles(CONTRACT_GLOBS)) {
    try {
      modules.push((await import(`../${file}`)) as LoadedModule);
    } catch (error) {
      errors.push(`${file}: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  return { types: deriveTypes({ modules }), errors };
}

interface PrintableGap {
  pluginId: string;
  kind: string;
  message: string;
}

function printGaps(gaps: PrintableGap[]): void {
  const byPlugin = new Map<string, PrintableGap[]>();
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
  const { types, errors: contractErrors } = await deriveTeamScopableTypes();
  const { plugins, errors: pluginErrors } = await loadFrontendPlugins();
  const {
    pages: settingsPages,
    contributions: settingsContributions,
    errors: settingsErrors,
  } = await loadSettingsPages();

  const importErrors = [...contractErrors, ...pluginErrors, ...settingsErrors];
  if (importErrors.length > 0) {
    console.error("❌ Could not import some modules (cannot audit them):");
    for (const error of importErrors) console.error(`   - ${error}`);
    process.exit(1);
  }

  const gaps: PrintableGap[] = [
    ...auditManageCapabilities({ plugins, teamScopableTypes: types }).map(
      (gap) => ({
        pluginId: gap.pluginId,
        kind: "route-gate",
        message: gap.message,
      }),
    ),
    ...auditSettingsCapabilities({
      pages: settingsPages,
      teamScopableTypes: types,
    }).map((gap) => ({
      pluginId: gap.pluginId,
      kind: gap.kind,
      message: gap.message,
    })),
    // Organization and Platform settings show only what you can change.
    ...auditSettingsChangeGates({
      pages: settingsPages,
      contributions: settingsContributions,
    }).map((gap) => ({
      pluginId: gap.pluginId,
      kind: "read-gate" as const,
      message: gap.message,
    })),
    // ... and so does every page PLACED under them (breadcrumbs, sidebar
    // highlight and palette show the settings trail to whoever opens it).
    ...auditSettingsTreeRoutes({ plugins }).map((gap) => ({
      pluginId: gap.pluginId,
      kind: "read-gate-under-settings" as const,
      message: gap.message,
    })),
  ];

  if (gaps.length === 0) {
    console.log(
      `✓ Manage-capability gating is consistent (${plugins.length} plugins, ` +
        `${settingsPages.length} settings pages, ` +
        `${types.size} team-scopable types, no gaps).`,
    );
    return;
  }

  console.error(
    `❌ Found ${gaps.length} frontend/backend RLAC gating gap(s). A management ` +
      `route gated on a team-scopable manage rule must declare a matching ` +
      `manageCapability (see .claude/rules/rlac.md):`,
  );
  printGaps(gaps);
  console.error(
    `\nTeam-scopable types (from backend contracts): ` +
      `${[...types].toSorted().join(", ")}`,
  );
  process.exit(1);
}

await main();
