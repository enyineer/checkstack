#!/usr/bin/env bun
/**
 * Capability guard (CI, not wired into workflows yet).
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
 * Modes (until wave 2 gives every plugin capabilities):
 *   - default:       fails (exit 1) on 1 and 2 only. Unclaimed rules (3) are
 *                    printed as a warning and do not fail.
 *   - --report-only: prints everything and always exits 0.
 *   - --strict:      also fails on unclaimed rules (the end state; switch CI to
 *                    this once every rule belongs to a capability).
 *
 * Run: `bun run check:capabilities [--report-only | --strict]`.
 * Docs: docs/src/content/docs/developer-guide/backend/capabilities.md
 */
import { Glob } from "bun";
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
      errors.push(`${file}: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  return modules;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const reportOnly = args.has("--report-only");
  const strict = args.has("--strict");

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
  const code = exitCodeFor({ audit, strict, reportOnly });
  const hasFindings =
    audit.registryIssues.length > 0 ||
    audit.unknownRules.length > 0 ||
    audit.unclaimedRules.length > 0;

  if (hasFindings) {
    (code === 0 ? console.log : console.error)(formatAudit({ audit }));
  } else {
    console.log(
      `Capabilities are consistent (${audit.capabilityCount} capabilities, ${audit.ruleCount} rules).`,
    );
  }
  process.exit(code);
}

await main();
