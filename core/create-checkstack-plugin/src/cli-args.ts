/**
 * Argument parsing for the `create-checkstack-plugin` CLI.
 *
 * Kept pure (no IO) so it can be unit-tested. The options and what they mean
 * are in `CLI_HELP`, next to the parser; an option that is not listed there is
 * an error, never ignored (a mistyped `--scop acme` once scaffolded an unscoped
 * plugin).
 */
import { parseArgs } from "node:util";
import {
  describeFamilies,
  familyIdSchema,
  FAMILY_IDS,
  type FamilyId,
} from "@checkstack/scripts/scaffold";

export interface CliArgs {
  /** Positional target directory, if given. */
  targetDir?: string;
  /** Explicit scope (without `@`), or "" if `--no-scope`, or undefined. */
  scope?: string;
  /** Who the plugin belongs to (`package.json` author), if given. */
  author?: string;
  /** SPDX license id, if given. */
  license?: string;
  /** Repository URL, if given. */
  repository?: string;
  versionTag: string;
  registry?: string;
  git: boolean;
  /**
   * `single` (default): ONE package with `src/{common,backend,frontend}`.
   * `packages` (`--packages`): the common/backend/frontend trio.
   */
  layout: "single" | "packages";
  /**
   * Also scaffold `<name>-backend-api`, the backend contract package other
   * plugins' backends depend on instead of this plugin's backend. Implies the
   * three-package layout.
   */
  withBackendApi: boolean;
  /**
   * Start from a plugin family (`healthcheck-strategy`, `notification-channel`,
   * ...). The workspace then holds the family's packages under `packages/`.
   */
  family?: FamilyId;
  /** Skip prompts and use defaults / provided flags. */
  yes: boolean;
  help: boolean;
}

/** Throws an `Error` whose message says what is wrong with the command line. */
export function parseCliArgs({
  argv,
  env = {},
}: {
  argv: string[];
  env?: Record<string, string | undefined>;
}): CliArgs {
  // Strict: an unknown option and a missing value both throw.
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      scope: { type: "string" },
      "no-scope": { type: "boolean", default: false },
      author: { type: "string" },
      license: { type: "string" },
      repository: { type: "string" },
      "version-tag": { type: "string", default: "latest" },
      registry: { type: "string" },
      packages: { type: "boolean", default: false },
      "with-backend-api": { type: "boolean", default: false },
      family: { type: "string" },
      "no-git": { type: "boolean", default: false },
      yes: { type: "boolean", short: "y", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (positionals.length > 1) {
    throw new Error(`Expected one target directory, got: ${positionals.join(", ")}`);
  }
  if (values.scope !== undefined && values["no-scope"]) {
    throw new Error("--scope and --no-scope exclude each other.");
  }

  let family: FamilyId | undefined;
  if (values.family !== undefined) {
    const parsed = familyIdSchema.safeParse(values.family);
    if (!parsed.success) {
      throw new Error(`--family needs one of: ${FAMILY_IDS.join(", ")}.`);
    }
    family = parsed.data;
  }
  const withBackendApi = values["with-backend-api"];
  const layout = values.packages || withBackendApi ? "packages" : "single";
  if (family !== undefined && layout === "packages") {
    throw new Error(
      `--family ${family} decides the packages itself; it cannot be combined with --packages or --with-backend-api.`,
    );
  }

  const scope = values["no-scope"] ? "" : values.scope;
  return {
    targetDir: positionals[0],
    scope: scope === undefined ? undefined : normalizeScope({ scope }),
    author: values.author,
    license: values.license,
    repository: values.repository,
    versionTag: values["version-tag"],
    registry: values.registry ?? env.CHECKSTACK_SCAFFOLD_REGISTRY,
    git: !values["no-git"],
    layout,
    withBackendApi,
    family,
    yes: values.yes,
    help: values.help,
  };
}

/**
 * An npm scope without its `@` (people type it either way). Throws when it is
 * not a scope; empty means unscoped.
 */
export function normalizeScope({ scope }: { scope: string }): string {
  const bare = scope.trim().replace(/^@/, "");
  const check = validateScope(bare);
  if (!check.valid) throw new Error(`Invalid scope '${scope}': ${check.error}`);
  return bare;
}

/** Validate an npm scope (without the leading `@`). Empty is allowed (unscoped). */
export function validateScope(scope: string): { valid: boolean; error?: string } {
  if (scope === "") return { valid: true };
  if (!/^[a-z\d][a-z\d._-]*$/.test(scope)) {
    return {
      valid: false,
      error:
        "Scope must start with a lowercase letter or digit and contain only " +
        "lowercase letters, digits, '.', '_', or '-'.",
    };
  }
  if (scope === "checkstack") {
    return {
      valid: false,
      error:
        "'checkstack' is the scope of Checkstack's own packages. Use your npm user or organization name",
    };
  }
  return { valid: true };
}

export const CLI_HELP = `Usage: create-checkstack-plugin [target-dir] [options]

Scaffold a standalone Checkstack plugin workspace with concrete published
@checkstack/* versions, ready to \`bun install && bun run dev\`. The plugin is
ONE package with a common, backend and frontend part (src/common, src/backend,
src/frontend); --packages scaffolds the three-package form instead.

Options:
  --scope <name>        npm scope (e.g. acme). Prompted if omitted.
  --no-scope            Publish the plugin unscoped (widget, or widget-backend, ...).
  --author <name>       Who the plugin belongs to ("Ada <ada@acme.example>").
                        Shown to whoever installs it. Default: your git
                        user.name.
  --license <id>        SPDX license id (e.g. MIT, Apache-2.0). Default:
                        UNLICENSED, which gives nobody a right to use it.
  --repository <url>    Where the source lives. Left out by default.
  --family <id>         Start from a plugin family: a working example that
                        contributes to a host extension point, e.g.
                        healthcheck-strategy, notification-channel,
                        storage-backend. The plugin id gets the family prefix
                        (acme -> healthcheck-acme). Excludes --packages and
                        --with-backend-api. Families:
${describeFamilies()
  .map((line) => `                          ${line}`)
  .join("\n")}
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
`;
