#!/usr/bin/env bun
import path from "node:path";
import fs from "node:fs";
import inquirer from "inquirer";
import { extractErrorMessage } from "@checkstack/common";
import {
  familyBaseName,
  familyLocalName,
  familySeeIt,
  getFamily,
  titleOf,
  validateNewPluginId,
  validatePluginName,
  type PluginFamily,
  type PluginOwnership,
} from "@checkstack/scripts/scaffold";
import {
  CLI_HELP,
  normalizeScope,
  parseCliArgs,
  type CliArgs,
} from "./cli-args";
import { initGitRepo } from "./git";
import { createNpmViewResolver } from "./npm-view-resolver";
import {
  DEFAULT_LICENSE,
  defaultAuthor,
  resolveOwnership,
  validateLicense,
} from "./ownership";
import {
  scaffoldStandaloneWorkspace,
  localSiblingNames,
} from "./scaffold-standalone";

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
  ownership: PluginOwnership;
}

/**
 * The plugin id a name becomes (a family adds its prefix: `acme` ->
 * `healthcheck-acme`), or what is wrong with it.
 */
export function pluginIdFor({
  family,
  name,
}: {
  family: PluginFamily | undefined;
  name: string;
}): { pluginId: string } | { error: string } {
  // The name as typed first: a prefix would hide a leading digit.
  const typed = validatePluginName(name);
  if (!typed.valid) return { error: typed.error ?? "Invalid plugin name" };
  try {
    const pluginId = family ? familyBaseName({ family, name }) : name;
    const check = validateNewPluginId({ pluginId });
    return check.valid
      ? { pluginId }
      : { error: check.error ?? "Invalid plugin name" };
  } catch (error) {
    return { error: extractErrorMessage(error) };
  }
}

/** Ask one text question; `validate` returns what is wrong, if anything. */
async function ask({
  message,
  initial,
  validate = () => undefined,
}: {
  message: string;
  initial?: string;
  validate?: (value: string) => string | undefined;
}): Promise<string> {
  const { answer } = await inquirer.prompt<{ answer: string }>([
    {
      type: "input",
      name: "answer",
      message,
      default: initial,
      validate: (input: string) => validate(input.trim()) ?? true,
      filter: (input: string) => input.trim(),
    },
  ]);
  return answer;
}

async function gatherAnswers(args: CliArgs): Promise<Answers> {
  const family = args.family ? getFamily({ id: args.family }) : undefined;
  const typedName = args.targetDir
    ? path.basename(path.resolve(args.targetDir))
    : undefined;

  if (args.yes) {
    const name = typedName ?? "widget";
    const result = pluginIdFor({ family, name });
    if ("error" in result) {
      throw new Error(`Invalid plugin name '${name}': ${result.error}.`);
    }
    return {
      baseName: result.pluginId,
      scope: args.scope ?? "",
      targetDir: path.resolve(args.targetDir ?? result.pluginId),
      ownership: resolveOwnership(args),
    };
  }

  const name = await ask({
    message: "Plugin base name (e.g. 'widget'):",
    initial: typedName,
    validate: (input) => {
      const result = pluginIdFor({ family, name: input });
      return "error" in result ? result.error : undefined;
    },
  });
  const result = pluginIdFor({ family, name });
  if ("error" in result) throw new Error(result.error);

  const scope =
    args.scope ??
    normalizeScope({
      scope: await ask({
        message: "npm scope (leave blank to publish unscoped):",
        initial: "",
        validate: (input) => {
          try {
            normalizeScope({ scope: input });
            return undefined;
          } catch (error) {
            return extractErrorMessage(error);
          }
        },
      }),
    });
  const author =
    args.author ??
    (await ask({
      message: "Author, shown to whoever installs the plugin:",
      initial: defaultAuthor(),
    }));
  const license =
    args.license ??
    (await ask({
      message: `License (an SPDX id such as MIT; ${DEFAULT_LICENSE} gives nobody a right to use it):`,
      initial: DEFAULT_LICENSE,
      validate: (input) => validateLicense({ license: input }).error,
    }));

  return {
    baseName: result.pluginId,
    scope,
    targetDir: path.resolve(args.targetDir ?? result.pluginId),
    ownership: resolveOwnership({ author, license, repository: args.repository }),
  };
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
    console.log(CLI_HELP);
    return 0;
  }

  const { baseName, scope, targetDir, ownership } = await gatherAnswers(args);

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
    ownership,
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

  console.log(
    `Author: ${ownership.author}. License: ${ownership.license}. Both are in the package.json files; change them before you publish.`,
  );

  if (args.git) {
    initGitRepo({ dir: targetDir });
  }

  printNextSteps({ targetDir, baseName, family });
  return 0;
}

function printNextSteps({
  targetDir,
  baseName,
  family,
}: {
  targetDir: string;
  baseName: string;
  family: PluginFamily | undefined;
}): void {
  const rel = path.relative(process.cwd(), targetDir) || ".";
  const seeIt =
    family &&
    familySeeIt({
      family,
      title: titleOf({ name: familyLocalName({ family, baseName }) }),
    });
  console.log("\nDone. Next steps:");
  console.log(`  1. cd ${rel}`);
  console.log("  2. bun install");
  console.log("  3. bun run dev    # no database to set up");
  console.log(
    seeIt
      ? `  4. Open ${seeIt.url}: ${seeIt.where}`
      : "  4. Open http://localhost:5173: your page is under Explore in the sidebar",
  );
  console.log("\nREADME.md has the rest: tests, checks, packing and publishing.\n");
}

if (import.meta.main) {
  try {
    process.exit(await run({ argv: process.argv.slice(2), env: process.env }));
  } catch (error) {
    // A wrong flag or name is the caller's to fix: the message, not a stack.
    console.error(`Error: ${extractErrorMessage(error)}`);
    console.error("Run create-checkstack-plugin --help for the options.");
    process.exit(1);
  }
}
