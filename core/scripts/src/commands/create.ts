#!/usr/bin/env bun
import inquirer from "inquirer";
import path from "node:path";
import { existsSync } from "node:fs";
import {
  validatePluginName,
  pluginExists,
  packageExists,
  extractBaseName,
} from "../utils/validation";
import { registerHelpers } from "../utils/template";
import {
  scaffoldPluginSet,
  scaffoldSinglePackage,
  refreshMonorepoReferences,
  writeMonorepoChangeset,
  type PackageType,
  type ScaffoldMode,
} from "../scaffold/scaffold-plugin";
import {
  CREATE_HELP,
  DEFAULT_KIND,
  DEFAULT_LOCATION,
  KINDS,
  parseCreateArgs,
  typesForKind,
  type CreateArgs,
} from "./create-args";

type Kind = (typeof KINDS)[number];
type Location = "core" | "plugins";

const KIND_CHOICES: { name: string; value: Kind }[] = [
  {
    name: "full      - Whole plugin: common + backend + frontend",
    value: "full",
  },
  { name: "backend   - Backend plugin with oRPC router", value: "backend" },
  {
    name: "frontend  - Frontend plugin with React components",
    value: "frontend",
  },
  {
    name: "common    - Common plugin with contracts and types",
    value: "common",
  },
  {
    name: "backend-api - Backend contract: extension points, hooks, interfaces other backends import",
    value: "backend-api",
  },
  { name: "node      - Node.js utility package", value: "node" },
  { name: "react     - React component library package", value: "react" },
];

const LOCATION_CHOICES: { name: string; value: Location }[] = [
  {
    name: "plugins/ - Replaceable provider (optional, swappable)",
    value: "plugins",
  },
  {
    name: "core/    - Core platform component (essential, non-replaceable)",
    value: "core",
  },
];

interface Answers {
  baseName: string;
  kind: Kind;
  /** Whole plugin as one `checkstack.type: "plugin"` package. */
  single: boolean;
  /** Also scaffold the `*-backend-api` contract package. */
  withBackendApi: boolean;
  location: Location;
  description: string;
}

function defaultDescription({
  baseName,
  location,
}: {
  baseName: string;
  location: Location;
}): string {
  const title = baseName.charAt(0).toUpperCase() + baseName.slice(1);
  return `${title} ${location === "core" ? "package" : "plugin"}`;
}

/** Resolve every answer from flags, prompting only for what is missing. */
async function gatherAnswers({ args }: { args: CreateArgs }): Promise<Answers> {
  if (args.yes && args.name === undefined) {
    throw new Error("--yes needs a name: bun run create <name> --yes");
  }

  let kind: Kind = args.kind ?? DEFAULT_KIND;
  if (args.kind === undefined && !args.yes && !args.single) {
    const answer = await inquirer.prompt<{ kind: Kind }>([
      {
        type: "list",
        name: "kind",
        message: "What do you want to create?",
        choices: KIND_CHOICES,
      },
    ]);
    kind = answer.kind;
  }

  let withBackendApi = args.withBackendApi;
  if (
    !withBackendApi &&
    !args.yes &&
    !args.single &&
    (kind === "full" || kind === "backend")
  ) {
    const answer = await inquirer.prompt<{ withBackendApi: boolean }>([
      {
        type: "confirm",
        name: "withBackendApi",
        message:
          "Also create a backend contract package (<name>-backend-api) so other plugins' backends can extend this one?",
        default: false,
      },
    ]);
    withBackendApi = answer.withBackendApi;
  }

  let location: Location = args.location ?? DEFAULT_LOCATION;
  if (args.location === undefined && !args.yes) {
    const answer = await inquirer.prompt<{ location: Location }>([
      {
        type: "list",
        name: "location",
        message: "Where should it be created?",
        choices: LOCATION_CHOICES,
      },
    ]);
    location = answer.location;
  }

  let baseName = args.name === undefined ? "" : extractBaseName(args.name);
  if (args.name === undefined) {
    const answer = await inquirer.prompt<{ baseName: string }>([
      {
        type: "input",
        name: "baseName",
        message: "Name (e.g. 'catalog' for 'catalog-backend'):",
        validate: (input: string) => {
          const validation = validatePluginName(extractBaseName(input.trim()));
          return validation.valid || validation.error || false;
        },
        filter: (input: string) => extractBaseName(input.trim()),
      },
    ]);
    baseName = answer.baseName;
  }

  const fallback = defaultDescription({ baseName, location });
  let description = args.description ?? fallback;
  if (args.description === undefined && !args.yes) {
    const answer = await inquirer.prompt<{ description: string }>([
      {
        type: "input",
        name: "description",
        message: "Description (optional):",
        default: fallback,
      },
    ]);
    description = answer.description;
  }

  return {
    baseName,
    kind,
    single: args.single,
    withBackendApi,
    location,
    description,
  };
}

function findExisting({
  baseName,
  types,
  rootDir,
}: {
  baseName: string;
  types: readonly PackageType[];
  rootDir: string;
}): string[] {
  return types
    .filter(
      (pluginType) =>
        pluginExists({ baseName, pluginType, rootDir }) ||
        packageExists({ baseName, pluginType, rootDir }),
    )
    .map((pluginType) => `${baseName}-${pluginType}`);
}

/** A single-package plugin is named after the plugin: `<location>/<baseName>`. */
function findExistingSingle({
  baseName,
  rootDir,
}: {
  baseName: string;
  rootDir: string;
}): string[] {
  return ["core", "plugins"]
    .filter((location) => existsSync(path.join(rootDir, location, baseName)))
    .map((location) => `${location}/${baseName}`);
}

async function scaffoldOnePackage({
  mode,
  baseName,
  description,
}: {
  mode: ScaffoldMode;
  baseName: string;
  description: string;
}): Promise<{ createdFiles: string[]; packageNames: string[] }> {
  const result = await scaffoldSinglePackage({ mode, baseName, description });
  return {
    createdFiles: result.createdFiles,
    packageNames: [`@checkstack/${result.templateData.pluginName}`],
  };
}

function printSinglePackageNextSteps({ baseName }: { baseName: string }) {
  console.log("Next steps:");
  console.log("  1. bun install");
  console.log(
    `  2. Define the contract in ${baseName}/src/common (access.ts, schemas.ts, rpc-contract.ts)`,
  );
  console.log(
    `  3. Implement ${baseName}/src/backend/router.ts and schema.ts, then run`,
  );
  console.log(`     bun run --filter '@checkstack/${baseName}' generate`);
  console.log(`  4. Build your pages in ${baseName}/src/frontend/components/`);
  console.log(
    "  5. Review the changeset in .changeset/, then run bun run typecheck && bun run lint\n",
  );
}

function printNextSteps({
  kind,
  baseName,
  types,
}: {
  kind: Kind;
  baseName: string;
  types: readonly PackageType[];
}) {
  console.log("Next steps:");
  console.log("  1. bun install");
  if (kind === "full" || kind === "common") {
    console.log(
      `  2. Define the contract in ${baseName}-common/src (access.ts, schemas.ts, rpc-contract.ts)`,
    );
  }
  if (types.includes("backend-api")) {
    console.log(
      `  2b. Declare what other plugins' backends extend in ${baseName}-backend-api/src/index.ts.`,
    );
    console.log(
      `      They depend on @checkstack/${baseName}-backend-api, never on ${baseName}-backend.`,
    );
  }
  if (kind === "full" || kind === "backend") {
    console.log(
      `  3. Implement ${baseName}-backend/src/router.ts and src/schema.ts, then run`,
    );
    console.log(
      `     bun run --filter '@checkstack/${baseName}-backend' generate`,
    );
  }
  if (kind === "full" || kind === "frontend") {
    console.log(
      `  4. Build your pages in ${baseName}-frontend/src/components/`,
    );
  }
  console.log(
    "  5. Review the changeset in .changeset/, then run bun run typecheck && bun run lint\n",
  );
}

export async function createCommand({ argv }: { argv: string[] }) {
  let args: CreateArgs;
  try {
    args = parseCreateArgs({ argv });
  } catch (error) {
    console.error(`\nError: ${(error as Error).message}\n`);
    console.error(CREATE_HELP);
    process.exit(1);
  }
  if (args.help) {
    console.log(CREATE_HELP);
    return;
  }

  console.log("\nCheckstack package generator\n");
  registerHelpers();

  const rootDir = process.cwd();
  const answers = await gatherAnswers({ args });
  const { baseName, kind, single, withBackendApi, location, description } =
    answers;
  const types = typesForKind({ kind, withBackendApi });

  const existing = single
    ? findExistingSingle({ baseName, rootDir })
    : findExisting({ baseName, types, rootDir });
  if (existing.length > 0) {
    console.error(`\nError: ${existing.join(", ")} already exist.\n`);
    process.exit(1);
  }

  if (!args.yes) {
    const { confirmed } = await inquirer.prompt<{ confirmed: boolean }>([
      {
        type: "confirm",
        name: "confirmed",
        message: `Create ${single ? baseName : types.map((type) => `${baseName}-${type}`).join(", ")} in ${location}/?`,
        default: true,
      },
    ]);
    if (!confirmed) {
      console.log("\nCreation cancelled.\n");
      process.exit(0);
    }
  }

  const mode: ScaffoldMode = { kind: "monorepo", rootDir, location };

  try {
    const { createdFiles, packageNames } = single
      ? await scaffoldOnePackage({ mode, baseName, description })
      : await scaffoldPluginSet({ mode, baseName, description, types });
    for (const file of createdFiles) {
      console.log(`  created ${path.relative(rootDir, file)}`);
    }

    const changeset = writeMonorepoChangeset({
      rootDir,
      baseName,
      description,
      packageNames,
    });
    console.log(`  created ${path.relative(rootDir, changeset)}`);

    // Wire the new packages into the typecheck graph (tsconfig references).
    console.log("\nRefreshing TypeScript project references...");
    if (refreshMonorepoReferences({ mode }) !== 0) {
      console.warn(
        "Failed to refresh references automatically. Run `bun run typecheck:references:generate` manually before typechecking.",
      );
    }

    console.log(`\nCreated ${packageNames.join(", ")}.\n`);
    if (single) printSinglePackageNextSteps({ baseName });
    else printNextSteps({ kind, baseName, types });
  } catch (error) {
    console.error(`\nError creating ${baseName}: ${error}\n`);
    process.exit(1);
  }
}

// Run the command when executed directly
if (import.meta.main) {
  await createCommand({ argv: process.argv.slice(2) });
}
