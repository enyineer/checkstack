import { parseArgs } from "node:util";
import { z } from "zod";
import { extractBaseName, validatePluginName } from "../utils/validation";
import { PACKAGE_TYPES, type PackageType } from "../scaffold/scaffold-plugin";
import {
  describeFamilies,
  familyBaseName,
  familyIdSchema,
  getFamily,
} from "../scaffold/families";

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
  /**
   * Also scaffold the plugin's `*-backend-api` contract package (the extension
   * points, hooks and interfaces other plugins' backends import instead of this
   * plugin's backend). Applies to `full` and `backend`.
   */
  withBackendApi: z.boolean(),
  /**
   * Start from a plugin FAMILY (a health-check strategy, a notification
   * channel, a storage adapter, ...): a working example that contributes to the
   * family's extension point. See `scaffold/families.ts`.
   */
  family: familyIdSchema.optional(),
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
      "with-backend-api": { type: "boolean", default: false },
      family: { type: "string" },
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
    withBackendApi: values["with-backend-api"],
    family: values.family,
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
  if (parsed.data.family !== undefined) {
    const conflicting = [
      parsed.data.kind !== undefined && "--kind",
      parsed.data.single && "--single",
      parsed.data.withBackendApi && "--with-backend-api",
    ].filter(Boolean);
    if (conflicting.length > 0) {
      throw new Error(
        `--family ${parsed.data.family} decides the packages itself; it cannot be combined with ${conflicting.join(" or ")}.`,
      );
    }
  }
  if (parsed.data.single && parsed.data.kind !== undefined && parsed.data.kind !== "full") {
    throw new Error(
      `--single scaffolds a whole plugin as one package; it cannot be combined with --kind ${parsed.data.kind}.`,
    );
  }
  if (parsed.data.withBackendApi) {
    if (parsed.data.single) {
      throw new Error(
        "--with-backend-api needs the three-package form; it cannot be combined with --single.",
      );
    }
    const { kind } = parsed.data;
    if (kind !== undefined && kind !== "full" && kind !== "backend") {
      throw new Error(
        `--with-backend-api adds the contract package to a full plugin or a backend; it cannot be combined with --kind ${kind}.`,
      );
    }
  }
  const { name } = parsed.data;
  if (name !== undefined) {
    const check = validatePluginName(extractBaseName(name));
    if (!check.valid) {
      throw new Error(`Invalid name '${name}': ${check.error}`);
    }
    if (parsed.data.family !== undefined) {
      // Throws a readable error when the prefixed name is not a valid plugin id.
      familyBaseName({
        family: getFamily({ id: parsed.data.family }),
        name: extractBaseName(name),
      });
    }
  }
  return parsed.data;
}

/**
 * The package types a kind emits, in dependency order. `withBackendApi` adds the
 * plugin's `*-backend-api` contract package to a `full` plugin or a `backend`.
 */
export function typesForKind({
  kind,
  withBackendApi = false,
}: {
  kind: CreateArgs["kind"];
  withBackendApi?: boolean;
}): PackageType[] {
  if (kind === undefined || kind === "full") {
    return withBackendApi
      ? ["common", "backend-api", "backend", "frontend"]
      : ["common", "backend", "frontend"];
  }
  if (kind === "backend" && withBackendApi) return ["backend-api", "backend"];
  return [kind];
}

export const CREATE_HELP = `Usage: bun run create [name] [options]

Scaffold a plugin (common + backend + frontend) or one package in this
monorepo. A whole plugin is three packages (widget-common, widget-backend,
widget-frontend) unless --single asks for ONE package with all three parts.
--family starts from a working example of a plugin family instead.
Missing values are prompted for unless --yes is given.

Options:
  --family <id>          Start from a plugin family: a working example that
                         contributes to the family's extension point. The name
                         gets the family's prefix (acme -> healthcheck-acme).
                         Cannot be combined with --kind, --single or
                         --with-backend-api. Families:
${describeFamilies()
  .map((line) => `                           ${line}`)
  .join("\n")}
  --kind <kind>          full (default), backend, frontend, common, backend-api, node, react
  --with-backend-api     Also scaffold <name>-backend-api, the backend contract package
                         other plugins' backends depend on (full and backend only)
  --single               Scaffold the whole plugin as ONE package
                         (checkstack.type "plugin", src/{common,backend,frontend})
  --location <dir>       plugins (default) or core
  --description <text>   Package description (default: "<Name> plugin")
  --yes, -y              Accept defaults, never prompt (a name is required)
  --help, -h             Show this message

Example:
  bun run create widget --kind full --location plugins --yes
  bun run create widget --single --yes
  bun run create widget --kind full --with-backend-api --yes
  bun run create acme --family notification-channel --yes
`;
