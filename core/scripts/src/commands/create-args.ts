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
  /** Scaffold the whole plugin as ONE package (`checkstack.type: "plugin"`). */
  single: z.boolean(),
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
      single: { type: "boolean", default: false },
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
    single: values.single,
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
  if (parsed.data.single && parsed.data.kind !== undefined && parsed.data.kind !== "full") {
    throw new Error(
      `--single scaffolds a whole plugin as one package; it cannot be combined with --kind ${parsed.data.kind}.`,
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

Scaffold a plugin (common + backend + frontend) or one package in this
monorepo. A whole plugin is three packages (widget-common, widget-backend,
widget-frontend) unless --single asks for ONE package with all three parts.
Missing values are prompted for unless --yes is given.

Options:
  --kind <kind>          full (default), backend, frontend, common, node, react
  --single               Scaffold the whole plugin as ONE package
                         (checkstack.type "plugin", src/{common,backend,frontend})
  --location <dir>       plugins (default) or core
  --description <text>   Package description (default: "<Name> plugin")
  --yes, -y              Accept defaults, never prompt (a name is required)
  --help, -h             Show this message

Example:
  bun run create widget --kind full --location plugins --yes
  bun run create widget --single --yes
`;
