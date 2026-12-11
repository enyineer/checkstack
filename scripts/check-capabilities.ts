#!/usr/bin/env bun
/**
 * Capability guard (CI: `pr-checks.yml` and `bun run check`).
 *
 * Loads every `*-common` package's exported capabilities
 * (`core/*-common/src/capabilities.ts`, `plugins/*-common/src/capabilities.ts`)
 * and every exported access rule (`.../src/access.ts`), then reports:
 *
 *   1. Registry issues from `validateCapabilityRegistry`: duplicate ids,
 *      missing title/description, unknown or cyclic `requires`, a requirement on
 *      a higher level, a rule claimed by two capabilities, a publicSafe
 *      capability requiring a non-publicSafe one.
 *   2. Capability rules that no exported access rule defines.
 *   3. Rules that belong to NO capability.
 *
 * Every finding fails (exit 1); there is no report-only or lenient mode.
 *
 * Run: `bun run check:capabilities`.
 * Docs: docs/src/content/docs/developer-guide/backend/capabilities.md
 */
import { Glob } from "bun";
import { extractErrorMessage } from "../core/common/src/error-utils.ts";
import { validateGuestPresets } from "../core/auth-common/src/guest-presets.ts";
import {
  auditCapabilities,
  collectCapabilities,
  collectQualifiedRuleIds,
  exitCodeFor,
  formatAudit,
  type LoadedModule,
} from "../core/scripts/src/doctor/capabilities.logic.ts";

const CAPABILITY_GLOBS = [
  "core/*-common/src/capabilities.ts",
  "plugins/*-common/src/capabilities.ts",
];
const ACCESS_GLOBS = [
  "core/*-common/src/access.ts",
  "plugins/*-common/src/access.ts",
];

async function loadModules({
  globs,
  errors,
}: {
  globs: readonly string[];
  errors: string[];
}): Promise<LoadedModule[]> {
  const files: string[] = [];
  for (const pattern of globs) {
    for await (const file of new Glob(pattern).scan(".")) files.push(file);
  }
  files.sort();
  const modules: LoadedModule[] = [];
  for (const file of files) {
    try {
      modules.push((await import(`../${file}`)) as LoadedModule);
    } catch (error) {
      errors.push(`${file}: ${extractErrorMessage(error).split("\n")[0]}`);
    }
  }
  return modules;
}

async function main(): Promise<void> {
  const importErrors: string[] = [];
  const capabilityModules = await loadModules({
    globs: CAPABILITY_GLOBS,
    errors: importErrors,
  });
  const accessModules = await loadModules({
    globs: ACCESS_GLOBS,
    errors: importErrors,
  });
  if (importErrors.length > 0) {
    console.error("Could not import some modules (cannot audit them):");
    for (const error of importErrors) console.error(`   - ${error}`);
    process.exit(1);
  }

  const capabilities = collectCapabilities({ modules: capabilityModules });
  const audit = auditCapabilities({
    capabilities,
    ruleIds: collectQualifiedRuleIds({ modules: accessModules }),
  });
  // The guest presets (`GUEST_ACCESS_PRESETS`) must only name real, public-safe capabilities.
  const guestIssues = validateGuestPresets({ registry: capabilities });
  if (guestIssues.length > 0) {
    console.error("Guest access presets are invalid:");
    for (const issue of guestIssues) {
      console.error(`   - ${issue.presetId}: ${issue.message}`);
    }
    process.exit(1);
  }
  const code = exitCodeFor({ audit });
  if (code === 0) {
    console.log(
      `Capabilities are consistent (${audit.capabilityCount} capabilities, ${audit.ruleCount} rules).`,
    );
  } else {
    console.error(formatAudit({ audit }));
  }
  process.exit(code);
}

await main();
