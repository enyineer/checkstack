import { parseArgs } from "node:util";
import { z } from "zod";
import { extractBaseName, validatePluginName } from "../utils/validation";
import { PACKAGE_TYPES, type PackageType } from "../scaffold/scaffold-plugin";

/** What `bun run create` can scaffold: a whole plugin or one package. */
export const KINDS = ["full", ...PACKAGE_TYPES] as const;
export const LOCATIONS = ["core", "plugins"] as const;

export const createArgsSchema = z.object({
  /** Base name, e.g. `widget`. Prompted for when omitted. */
  name: z.string().optional(),
  kind: z.enum(KINDS).optional(),
  location: z.enum(LOCATIONS).optional(),
  description: z.string().optional(),
  yes: z.boolean(),
  help: z.boolean(),
});

export type CreateArgs = z.infer<typeof createArgsSchema>;

export const DEFAULT_KIND = "full" as const;
export const DEFAULT_LOCATION = "plugins" as const;

/** Parse `bun run create` argv. Throws a readable Error on a bad flag or value. */
export function parseCreateArgs({ argv }: { argv: string[] }): CreateArgs {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      kind: { type: "string" },
      location: { type: "string" },
      description: { type: "string" },
      yes: { type: "boolean", short: "y", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (positionals.length > 1) {
    throw new Error(
      `Expected at most one name, got: ${positionals.join(", ")}`,
    );
  }
  const parsed = createArgsSchema.safeParse({
    name: positionals[0],
    kind: values.kind,
    location: values.location,
    description: values.description,
    yes: values.yes,
    help: values.help,
  });
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues
        .map((issue) => `--${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
    );
  }
  const { name } = parsed.data;
  if (name !== undefined) {
    const check = validatePluginName(extractBaseName(name));
    if (!check.valid) {
      throw new Error(`Invalid name '${name}': ${check.error}`);
    }
  }
  return parsed.data;
}

/** The package types a kind emits, in dependency order. */
export function typesForKind({ kind }: { kind: CreateArgs["kind"] }): PackageType[] {
  if (kind === undefined || kind === "full") {
    return ["common", "backend", "frontend"];
  }
  return [kind];
}

export const CREATE_HELP = `Usage: bun run create [name] [options]

Scaffold a plugin (common + backend + frontend) or a single package in this
monorepo. Missing values are prompted for unless --yes is given.

Options:
  --kind <kind>          full (default), backend, frontend, common, node, react
  --location <dir>       plugins (default) or core
  --description <text>   Package description (default: "<Name> plugin")
  --yes, -y              Accept defaults, never prompt (a name is required)
  --help, -h             Show this message

Example:
  bun run create widget --kind full --location plugins --yes
`;
