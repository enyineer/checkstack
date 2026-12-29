import { pluginError } from "./plugin-errors";
import { z } from "zod";
import { proc } from "./procedure-builder";
import type { AccessRule } from "./access-utils";
import type { Text } from "./text";
import type { AiWriteTool } from "./types";
import { Versioned } from "./config-versioning";
import type { MigrationChain } from "./migration";
import {
  redactSchema,
  schemaHasSecret,
  secretsOptionalSchema,
} from "./secret-schema";
import { partialUpdate } from "./partial-update";

/**
 * `defineSettings`: ONE declaration per set of settings.
 *
 * Declared in the owning plugin's `*-common` package, the definition emits
 *
 * - the stored shape: `id` (the config id inside the plugin's scope; PERSISTED,
 *   never rename it), `version` and the `migrations` that carry an old stored
 *   row forward, as a `Versioned`;
 * - the `get` and `update` contract procedures (`update` changes only the
 *   fields it is given, nested ones too: see {@link partialUpdate}), with their `meta.ai` (so the
 *   settings stay discoverable and proposable by agents), their access rule and
 *   a redacted output (secret fields never leave the backend);
 *
 * and the backend implements it with `env.registerSettings(def, { onChange })`
 * (see `@checkstack/backend-api`), reading it in handlers with
 * `settings.get(def)`. The settings page renders its form from the same
 * `schema`.
 *
 * A definition without `access` is an internal store: no procedures are
 * emitted and the owning plugin reads and writes it with `settings.get(def)` /
 * `settings.set(def, value)` behind its own API.
 *
 * @example
 * ```ts
 * export const findabilitySettings = defineSettings({
 *   id: "findability",
 *   version: 1,
 *   schema: z.object({ enabled: z.boolean().default(false) }),
 *   default: { enabled: false },
 *   access: navigationAccess.findability,
 *   names: { get: "getFindabilitySettings", update: "setFindabilitySettings" },
 *   ai: {
 *     get: { title: "Get findability settings", description: "Get the findability settings." },
 *     update: { title: "Update findability settings", description: "Change the findability settings." },
 *   },
 * });
 * export const navigationContract = { ...findabilitySettings.procedures };
 * ```
 */

type GetProcedure<Redacted> = ReturnType<typeof buildGetProcedure<Redacted>>;
type UpdateProcedure<Input, Redacted> = ReturnType<
  typeof buildUpdateProcedure<Input, Redacted>
>;

/** What `defineSettings` takes. */
export interface DefineSettingsOptions<
  TSchema extends z.ZodObject,
  TGet extends string,
  TUpdate extends string,
> {
  /**
   * The stored config id inside the plugin's scope. PERSISTED: the row of an
   * existing install is found by it, so an id that shipped never changes.
   */
  id: string;
  /** Current stored shape version. Raise it with a `migrations` step. */
  version: number;
  /** The settings shape. Mark secret fields with `secret()`. */
  schema: TSchema;
  /**
   * The typed migration chain from version 1 up to `version` (one step per
   * bump), built with `migrationChain<V1>()`. It must end in the shape the
   * schema accepts.
   */
  migrations?: MigrationChain<z.input<TSchema>>;
  /** The value in effect until someone saves (and for the fields a row lacks). */
  default: z.infer<TSchema>;
  /**
   * Who may read and change it. One rule for both, or `{ read, write }`.
   * Omit it for an internal store that emits no procedures.
   */
  access?: AccessRule | { read: AccessRule; write: AccessRule };
  /** Procedure names. Persisted in API snapshots, AI skills and the SDK. */
  names?: { get: TGet; update: TUpdate };
  /**
   * The human title (REQUIRED, never derived from the procedure name) and the
   * description agents search by of the get and update tools; required whenever
   * `access` is set.
   */
  ai?: {
    get: { title: Text; description: string };
    /**
     * `effect` defaults to `mutate`. A setting that deletes data once it is saved
     * (a retention) is `destructive`, so an agent never saves it on its own.
     */
    update: {
      title: Text;
      description: string;
      effect?: AiWriteTool["effect"];
    };
  };
  /**
   * Who the READ procedure reaches. `global` (default): callers holding the
   * read rule globally. `type`: also callers holding ANY team grant of the
   * rule's resource type, for a read-only platform value a team-scoped
   * manager's editor needs (the write stays global). See `rlac.md`.
   */
  readScope?: "global" | "type";
  /**
   * Refuse the UPDATE procedure for access tokens and connected apps
   * (`ProcedureMetadata.interactiveOnly`): for settings that bound what those
   * credentials may do.
   */
  updateInteractiveOnly?: true;
}

/** A settings definition. See {@link defineSettings}. */
export interface SettingsDefinition<
  T extends z.ZodObject = z.ZodObject,
  TGet extends string = string,
  TUpdate extends string = string,
> {
  readonly kind: "settings";
  readonly id: string;
  readonly version: number;
  /** The stored shape as a `Versioned` (what the config store reads and writes). */
  readonly config: Versioned<z.infer<T>>;
  readonly schema: T;
  readonly default: z.infer<T>;
  /** `schema` with every secret field removed: what a read returns. */
  readonly redactedSchema: z.ZodType<RedactedOf<T>, RedactedOf<T>>;
  /** Procedure names, when procedures are emitted. */
  readonly names: { get: TGet; update: TUpdate } | undefined;
  /** The contract entries; empty for an internal store. Spread into the contract. */
  readonly procedures: ProceduresOf<T, TGet, TUpdate>;
}

/**
 * What the config store needs of a definition: the part that does not depend on
 * the procedure names, so any `defineSettings` result is accepted.
 */
export type SettingsStoreDefinition<T extends z.ZodObject = z.ZodObject> = Pick<
  SettingsDefinition<T>,
  "kind" | "id" | "version" | "config" | "schema" | "default" | "redactedSchema"
>;

/** The shape a read returns: the settings without their secret fields. */
export type RedactedOf<T extends z.ZodObject> = z.infer<T>;

/**
 * What the get and update procedures return: the settings without their secret
 * values and, for settings that have a secret field, the names of those that
 * hold a stored value. A page passes them to its form, which then offers to
 * keep, replace or clear each one.
 */
export type SettingsReadOf<T extends z.ZodObject> = RedactedOf<T> & {
  storedSecretFields?: string[];
};

type UpdateInputOf<T extends z.ZodObject> = Partial<z.infer<T>>;

export type ProceduresOf<
  T extends z.ZodObject,
  TGet extends string,
  TUpdate extends string,
> = {
  [P in TGet]: GetProcedure<SettingsReadOf<T>>;
} & {
  [P in TUpdate]: UpdateProcedure<UpdateInputOf<T>, SettingsReadOf<T>>;
};

function buildGetProcedure<Redacted>({
  access,
  title,
  description,
  settingsId,
  output,
  readScope,
}: {
  access: AccessRule;
  title: Text;
  description: string;
  settingsId: string;
  output: z.ZodType<Redacted, Redacted>;
  readScope: "global" | "type";
}) {
  return proc({
    userType: "user",
    access: [access],
    instanceAccess: readScope === "type" ? { by: "type" } : { by: "global" },
    settings: { id: settingsId, kind: "get" } as const,
    ai: { effect: "read", label: title, description },
  }).output(output);
}

function buildUpdateProcedure<Input, Redacted>({
  access,
  title,
  description,
  effect,
  settingsId,
  input,
  output,
  interactiveOnly,
}: {
  access: AccessRule;
  title: Text;
  description: string;
  effect: AiWriteTool["effect"];
  settingsId: string;
  input: z.ZodType<Input, Input>;
  output: z.ZodType<Redacted, Redacted>;
  interactiveOnly?: true;
}) {
  return proc({
    userType: "user",
    access: [access],
    instanceAccess: { by: "global" },
    settings: { id: settingsId, kind: "update" } as const,
    ...(interactiveOnly ? { interactiveOnly } : {}),
    ai: { effect, label: title, description },
  })
    .input(input)
    .output(output);
}

function pascal(id: string): string {
  return id
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
}

export function defineSettings<
  TSchema extends z.ZodObject,
  const TGet extends string = string,
  const TUpdate extends string = string,
>(
  options: DefineSettingsOptions<TSchema, TGet, TUpdate>,
): SettingsDefinition<TSchema, TGet, TUpdate> {
  const {
    id,
    version,
    schema,
    migrations,
    access,
    ai,
  } = options;

  const config = new Versioned<z.infer<TSchema>, z.input<TSchema>>({
    version,
    // A generic `TSchema extends z.ZodObject` IS a
    // `ZodType<z.output<TSchema>, z.input<TSchema>>`, but the compiler cannot
    // relate zod's internal output type to `z.output` of an unresolved type
    // parameter. This restates the schema's own type; it erases nothing.
    schema: schema as unknown as z.ZodType<
      z.infer<TSchema>,
      z.input<TSchema>
    >,
    migrations,
  });
  const redactedSchema = redactSchema(schema) as z.ZodType<RedactedOf<TSchema>, RedactedOf<TSchema>>;

  let names: { get: TGet; update: TUpdate } | undefined;
  let procedures: Record<string, unknown> = {};
  if (access) {
    if (!ai) {
      throw pluginError({ code: "CSP313", message: `defineSettings("${id}"): "ai" (descriptions of the get and update tools) is required when "access" is set.` });
    }
    names = options.names ?? {
      get: `get${pascal(id)}Settings` as TGet,
      update: `update${pascal(id)}Settings` as TUpdate,
    };
    const { read, write } =
      "read" in access ? access : { read: access, write: access };
    // An object maps to an object: its secrets, at any depth, become optional.
    // Rebuilt from its shape: a cross-field rule cannot be checked on a patch
    // or on a kept secret. The save validates the merged value in full.
    const inputSchema = partialUpdate(
      z.object((secretsOptionalSchema(schema) as z.ZodObject).shape),
    );
    const readSchema = (
      schemaHasSecret(schema)
        ? z.object({
            ...(redactSchema(schema) as z.ZodObject).shape,
            storedSecretFields: z
              .array(z.string())
              .optional()
              .describe("The secret fields that hold a stored value."),
          })
        : redactedSchema
    ) as z.ZodType<SettingsReadOf<TSchema>, SettingsReadOf<TSchema>>;
    procedures = {
      [names.get]: buildGetProcedure({
        access: read,
        title: ai.get.title,
        description: ai.get.description,
        settingsId: id,
        output: readSchema,
        readScope: options.readScope ?? "global",
      }),
      [names.update]: buildUpdateProcedure({
        access: write,
        title: ai.update.title,
        description: ai.update.description,
        effect: ai.update.effect ?? "mutate",
        settingsId: id,
        input: inputSchema as unknown as z.ZodType<
          UpdateInputOf<TSchema>,
          UpdateInputOf<TSchema>
        >,
        output: readSchema,
        interactiveOnly: options.updateInteractiveOnly,
      }),
    };
  }

  return {
    kind: "settings",
    id,
    version,
    config,
    schema,
    default: options.default,
    redactedSchema,
    names,
    procedures: procedures as ProceduresOf<TSchema, TGet, TUpdate>,
  };
}
