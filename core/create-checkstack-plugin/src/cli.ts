#!/usr/bin/env bun
import path from "node:path";
import fs from "node:fs";
import inquirer from "inquirer";
import {
  parseCliArgs,
  validateBaseName,
  validateScope,
  type CliArgs,
} from "./cli-args";
import {
  scaffoldStandaloneWorkspace,
  localSiblingNames,
} from "./scaffold-standalone";
import { createNpmViewResolver } from "./npm-view-resolver";
import {
  describeFamilies,
  familyBaseName,
  familyLocalName,
  getFamily,
} from "@checkstack/scripts/scaffold";

const FAMILY_LIST = describeFamilies()
  .map((line) => `                          ${line}`)
  .join("\n");
import { initGitRepo } from "./git";

/**
 * `create-checkstack-plugin` — a thin standalone bootstrapper.
 *
 * Resolves a target dir + base name + scope (via flags or interactive
 * prompts), resolves concrete published `@checkstack/*` versions from the
 * registry's `latest` dist-tag, renders the standalone trio workspace via
 * the `@checkstack/scripts` engine, then `git init`s the result. All the
 * heavy lifting lives in `@checkstack/scripts`; this package only adds the
 * prompts, version resolution, and git wiring so `bun create
 * checkstack-plugin` / `bunx create-checkstack-plugin` work ergonomically.
 */

interface Answers {
  baseName: string;
  scope: string;
  targetDir: string;
}

/** The plugin id a name becomes: a family adds its prefix (`acme` -> `healthcheck-acme`). */
function pluginIdFor({ args, name }: { args: CliArgs; name: string }): string {
  return args.family
    ? familyBaseName({ family: getFamily({ id: args.family }), name })
    : name;
}

async function gatherAnswers(args: CliArgs): Promise<Answers> {
  if (args.yes) {
    const typed = args.targetDir
      ? path.basename(path.resolve(args.targetDir))
      : "widget";
    const baseCheck = validateBaseName(typed);
    if (!baseCheck.valid) {
      throw new Error(`Invalid plugin name '${typed}': ${baseCheck.error}`);
    }
    const baseName = pluginIdFor({ args, name: typed });
    return {
      baseName,
      scope: args.scope ?? "",
      targetDir: path.resolve(args.targetDir ?? baseName),
    };
  }

  const { baseName } = await inquirer.prompt<{ baseName: string }>([
    {
      type: "input",
      name: "baseName",
      message: "Plugin base name (e.g. 'widget'):",
      default: args.targetDir
        ? path.basename(path.resolve(args.targetDir))
        : undefined,
      validate: (input: string) => {
        const check = validateBaseName(input.trim());
        return check.valid || check.error || false;
      },
      filter: (input: string) => input.trim(),
    },
  ]);

  let scope = args.scope;
  if (scope === undefined) {
    const { scopeInput } = await inquirer.prompt<{ scopeInput: string }>([
      {
        type: "input",
        name: "scopeInput",
        message:
          "npm scope without '@' (leave blank to publish unscoped):",
        default: "",
        validate: (input: string) => {
          const check = validateScope(input.trim());
          return check.valid || check.error || false;
        },
        filter: (input: string) => input.trim(),
      },
    ]);
    scope = scopeInput;
  }

  const pluginId = pluginIdFor({ args, name: baseName });
  const targetDir = path.resolve(args.targetDir ?? pluginId);
  return { baseName: pluginId, scope, targetDir };
}

export async function run({
  argv,
  env,
}: {
  argv: string[];
  env: Record<string, string | undefined>;
}): Promise<number> {
  const args = parseCliArgs({ argv, env });
  if (args.help) {
    printHelp();
    return 0;
  }

  const { baseName, scope, targetDir } = await gatherAnswers(args);

  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length > 0) {
    console.error(`Target directory '${targetDir}' already exists and is not empty.`);
    return 1;
  }

  const family = args.family ? getFamily({ id: args.family }) : undefined;
  const description = family
    ? `${family.label} ${familyLocalName({ family, baseName })}`
    : `${baseName.charAt(0).toUpperCase()}${baseName.slice(1)} plugin`;

  const resolveVersion = createNpmViewResolver({
    registry: args.registry,
    versionTag: args.versionTag,
    localSiblings: localSiblingNames({
      baseName,
      packageScope: scope,
      layout: args.layout,
      withBackendApi: args.withBackendApi,
      // `baseName` is already the full plugin id: the prefix is not added twice.
      family: args.family,
    }),
  });

  console.log(`\nScaffolding ${baseName} plugin in ${targetDir} ...`);

  await scaffoldStandaloneWorkspace({
    rootDir: targetDir,
    baseName,
    description,
    packageScope: scope,
    layout: args.layout,
    withBackendApi: args.withBackendApi,
    family: args.family,
    resolveVersion,
  });

  console.log(
    args.family
      ? `Wrote the workspace root and the ${args.family} family packages.`
      : args.layout === "single"
      ? "Wrote the workspace root and ONE plugin package (src/common, src/backend, src/frontend)."
      : args.withBackendApi
        ? "Wrote the workspace root and the common/backend-api/backend/frontend packages."
        : "Wrote the workspace root and the common/backend/frontend trio.",
  );

  if (args.git) {
    initGitRepo({ dir: targetDir });
  }

  printNextSteps({ targetDir, baseName, family: args.family !== undefined });
  return 0;
}

function printNextSteps({
  targetDir,
  baseName,
  family,
}: {
  targetDir: string;
  baseName: string;
  family: boolean;
}): void {
  const rel = path.relative(process.cwd(), targetDir) || ".";
  console.log("\nDone. Next steps:");
  console.log(`  1. cd ${rel}`);
  console.log("  2. Start Postgres (see README.md)");
  console.log("  3. bun install");
  console.log("  4. bun run dev");
  console.log(
    family
      ? "  5. bun run test, then replace the example with your implementation\n"
      : `  5. POST http://localhost:3000/api/${baseName}/listItems\n`,
  );
}

function printHelp(): void {
  console.log(`Usage: create-checkstack-plugin [target-dir] [options]

Scaffold a standalone Checkstack plugin workspace with concrete published
@checkstack/* versions, ready to \`bun install && bun run dev\`. The plugin is
ONE package with a common, backend and frontend part (src/common, src/backend,
src/frontend); --packages scaffolds the three-package form instead.

Options:
  --scope <name>        npm scope without '@' (e.g. acme). Prompted if omitted.
  --no-scope            Publish the plugin unscoped (widget, or widget-backend, ...).
  --family <id>         Start from a plugin family: a working example that
                        contributes to a host extension point, e.g.
                        healthcheck-strategy, notification-channel,
                        storage-backend. The plugin id gets the family prefix
                        (acme -> healthcheck-acme). Excludes --packages and
                        --with-backend-api. Families:
${FAMILY_LIST}
  --packages            Scaffold three packages (widget-common, widget-backend,
                        widget-frontend) instead of one.
  --with-backend-api    Also scaffold widget-backend-api, the contract package
                        (extension points, hooks, interfaces) other plugins'
                        backends depend on instead of widget-backend. Implies
                        --packages.
  --version-tag <tag>   dist-tag to resolve versions from (default: latest).
  --registry <url>      Registry for version resolution
                        (env: CHECKSTACK_SCAFFOLD_REGISTRY).
  --no-git              Do not run \`git init\`.
  --yes, -y             Accept defaults without prompting.
  --help, -h            Show this message.
`);
}

if (import.meta.main) {
  const code = await run({ argv: process.argv.slice(2), env: process.env });
  process.exit(code);
}
