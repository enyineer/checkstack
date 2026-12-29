import { z } from "zod";
import {
  healStoredConfigs,
  mergeConfigSecrets,
  storedSecretFieldsOf,
  type AdvisoryLockService,
  type ConfigService,
} from "@checkstack/backend-api";
import {
  MAX_QUALIFIED_ID_CHARS,
  parseQualifiedId,
  resolveText,
  Versioned,
  type Logger,
} from "@checkstack/common";

import {
  type ClassSelection,
  type StorageSizeClass,
} from "@checkstack/storage-common";
import type { AdapterRegistry } from "./adapter-registry";
import type { AdapterSettingsChange } from "./adapter-secret-access";

/**
 * Where the settings live, all in Postgres through the platform config service
 * (secrets encrypted at rest), so every pod reads the same value:
 *
 * - `selection`: which adapter each size class stores NEW objects on.
 * - `adapter.<id>`: one adapter's settings (its own zod schema, credentials
 *   marked `secret()`).
 */

const SELECTION_ID = "selection";

// An id is read leniently: a stored choice that names an adapter nobody installs
// anymore must surface as "missing adapter" on the page, not fail the whole read.
const selectionSchema = z.object({
  small: z.string().max(MAX_QUALIFIED_ID_CHARS).nullable().default(null),
  large: z.string().max(MAX_QUALIFIED_ID_CHARS).nullable().default(null),
});
const selectionConfig = new Versioned({ version: 1, schema: selectionSchema });

const adapterConfigId = ({ adapterId }: { adapterId: string }) =>
  `adapter.${adapterId}`;

/**
 * What a save stores: the submitted settings, which are complete. Only a secret
 * cannot be read back, so a blank or absent one keeps its stored value, at any
 * depth, and the clear sentinel removes it. Any other blank field is empty.
 */
export function mergeAdapterInput({
  schema,
  stored,
  input,
}: {
  schema: z.ZodType;
  stored: Record<string, unknown> | undefined;
  input: Record<string, unknown>;
}): Record<string, unknown> {
  const provided = Object.fromEntries(
    Object.entries(input).filter(
      ([, value]) => value !== "" && value !== undefined && value !== null,
    ),
  );
  return mergeConfigSecrets({
    schema,
    incoming: provided,
    stored,
  });
}

/**
 * Rejects when the caller may not make this change. It runs on the very saved
 * settings the input is completed with, so a save in between cannot slip past.
 * Every call on behalf of a person passes it.
 */
export type AuthorizeSettings = (
  change: AdapterSettingsChange,
) => Promise<void>;

export interface AdapterConfigStore {
  /** The adapter a size class stores on, and why it is (not) usable. */
  classSelection(args: {
    sizeClass: StorageSizeClass;
  }): Promise<ClassSelection>;
  /** The chosen adapter id of a class, or undefined when none (no default applies). */
  selectedAdapterId(args: {
    sizeClass: StorageSizeClass;
  }): Promise<string | undefined>;
  select(args: {
    sizeClass: StorageSizeClass;
    adapterId: string | null;
  }): Promise<void>;
  /** Saved settings, decrypted, or undefined when never saved. */
  load(args: {
    adapterId: string;
  }): Promise<Record<string, unknown> | undefined>;
  /** Saved settings, or the schema's defaults when it accepts an empty config. */
  resolve(args: {
    adapterId: string;
  }): Promise<Record<string, unknown> | undefined>;
  /** Whether the adapter has saved settings or needs none. */
  isConfigured(args: { adapterId: string }): Promise<boolean>;
  view(args: {
    adapterId: string;
  }): Promise<Record<string, unknown> | undefined>;
  /** The secret settings that hold a saved value. */
  storedSecretFields(args: { adapterId: string }): Promise<string[]>;
  /** Validate and save complete settings (a blank secret keeps the stored one). */
  save(args: {
    adapterId: string;
    input: Record<string, unknown>;
    authorize?: AuthorizeSettings;
  }): Promise<void>;
  /** The settings a connection test should use: the unsaved input, else the stored ones. */
  candidate(args: {
    adapterId: string;
    input?: Record<string, unknown>;
    authorize?: AuthorizeSettings;
  }): Promise<Record<string, unknown> | undefined>;
  /**
   * Rewrite the saved settings that still name an adapter by its bare id
   * (`s3`) to the qualified id (`storage-s3.s3`): the class selection and the
   * `adapter.<id>` settings rows. Idempotent and safe on every pod at once.
   */
  migrateLegacyIds(): Promise<MigratedLegacyIds>;
  /** Boot step: read every saved config once (see `healStoredConfigs`). */
  heal(args: {
    advisoryLock: Pick<AdvisoryLockService, "tryAcquire">;
    logger: Pick<Logger, "debug">;
  }): Promise<void>;
}

/** What {@link AdapterConfigStore.migrateLegacyIds} rewrote. */
export interface MigratedLegacyIds {
  /** Settings rows renamed from `adapter.<legacy>` to `adapter.<qualified>`. */
  renamedSettings: Array<{ from: string; to: string }>;
  /** Class selections rewritten to a qualified id. */
  rewrittenSelections: Array<{
    sizeClass: StorageSizeClass;
    from: string;
    to: string;
  }>;
}

/**
 * The bare id an adapter was known by before ids were qualified: the local part
 * of its qualified id (`storage-s3.s3` was `s3`).
 */
const legacyIdOf = ({ adapterId }: { adapterId: string }) =>
  parseQualifiedId({ id: adapterId })?.localId;

export class AdapterConfigError extends Error {
  constructor({ message }: { message: string }) {
    super(message);
    this.name = "AdapterConfigError";
  }
}

export function createAdapterConfigStore({
  config,
  registry,
  readLegacyIds = false,
}: {
  config: ConfigService;
  registry: AdapterRegistry;
  /**
   * Resolve settings still saved under a bare adapter id (`local`) as the
   * qualified adapter (`storage-local.local`) when READING, without writing
   * anything. The running app renames them once at start (`migrateLegacyIds`);
   * a read-only process that can run before that (the speech prefetch
   * init-container on an upgrade) sets this instead.
   */
  readLegacyIds?: boolean;
}): AdapterConfigStore {
  const requireAdapter = ({ adapterId }: { adapterId: string }) => {
    const adapter = registry.get(adapterId);
    if (!adapter) {
      throw new AdapterConfigError({
        message: `The storage "${adapterId}" is not installed.`,
      });
    }
    return adapter;
  };

  const readAdapterSettings = async ({
    adapterId,
    adapter,
  }: {
    adapterId: string;
    adapter: ReturnType<typeof requireAdapter>;
  }) => {
    const saved = await config.get({
      id: adapterConfigId({ adapterId }),
      config: adapter.config,
    });
    if (saved !== undefined || !readLegacyIds) return saved;
    const legacy = legacyIdOf({ adapterId });
    if (legacy === undefined) return;
    return config.get({
      id: adapterConfigId({ adapterId: legacy }),
      config: adapter.config,
    });
  };

  const load: AdapterConfigStore["load"] = ({ adapterId }) => {
    const adapter = requireAdapter({ adapterId });
    // Read through the ADAPTER's own Versioned: a row saved at an older
    // settings version is migrated by the adapter's chain.
    return readAdapterSettings({ adapterId, adapter });
  };

  const resolve: AdapterConfigStore["resolve"] = async ({ adapterId }) => {
    const adapter = requireAdapter({ adapterId });
    const stored = await load({ adapterId });
    if (stored) return stored;
    const defaults = adapter.config.safeValidate({});
    return defaults.success ? defaults.data : undefined;
  };

  const isConfigured: AdapterConfigStore["isConfigured"] = async ({
    adapterId,
  }) => (await resolve({ adapterId })) !== undefined;

  const readSelection = async () =>
    (await config.get({ id: SELECTION_ID, config: selectionConfig })) ?? {
      small: null,
      large: null,
    };

  /** A bare id names the one installed adapter whose local id it is; anything else stays as saved. */
  const qualify = (chosen: string | null) => {
    if (chosen === null || registry.get(chosen)) return chosen;
    const matches = registry
      .list()
      .filter((adapter) => legacyIdOf({ adapterId: adapter.id }) === chosen);
    const [only] = matches;
    return matches.length === 1 && only !== undefined ? only.id : chosen;
  };

  /** The raw choice, or (reading legacy ids) the one adapter a bare id names. */
  const readEffectiveSelection = async () => {
    const selection = await readSelection();
    if (!readLegacyIds) return selection;
    return { small: qualify(selection.small), large: qualify(selection.large) };
  };

  /**
   * A stored selection, or the adapter that declares `defaultFor` this class
   * (no adapter id is special: the Postgres adapter declares it for `small`).
   */
  const effectiveAdapterId = async ({
    sizeClass,
  }: {
    sizeClass: StorageSizeClass;
  }): Promise<{ adapterId: string | null; isDefault: boolean }> => {
    const selection = await readEffectiveSelection();
    const chosen = selection[sizeClass];
    if (chosen) return { adapterId: chosen, isDefault: false };
    const declared = registry.defaultFor({ sizeClass });
    if (declared) return { adapterId: declared.id, isDefault: true };
    return { adapterId: null, isDefault: false };
  };

  return {
    async classSelection({ sizeClass }) {
      const { adapterId, isDefault } = await effectiveAdapterId({ sizeClass });
      if (!adapterId) {
        return {
          sizeClass,
          adapterId: null,
          isDefault,
          state: "unconfigured",
          message:
            sizeClass === "large"
              ? "Large files have no place to go. Choose S3-compatible storage or a local folder."
              : "Small files have no place to go.",
        };
      }
      const adapter = registry.get(adapterId);
      if (!adapter) {
        return {
          sizeClass,
          adapterId,
          isDefault,
          state: "missing-adapter",
          message: `The storage "${adapterId}" is not installed.`,
        };
      }
      if (!adapter.sizeClasses.includes(sizeClass)) {
        return {
          sizeClass,
          adapterId,
          isDefault,
          state: "unconfigured",
          message: `${resolveText(adapter.label)} cannot store ${sizeClass} files.`,
        };
      }
      if (!(await isConfigured({ adapterId }))) {
        return {
          sizeClass,
          adapterId,
          isDefault,
          state: "unconfigured",
          message: `${resolveText(adapter.label)} has no saved settings yet.`,
        };
      }
      return { sizeClass, adapterId, isDefault, state: "ready" };
    },

    async selectedAdapterId({ sizeClass }) {
      const { adapterId } = await effectiveAdapterId({ sizeClass });
      return adapterId ?? undefined;
    },

    async select({ sizeClass, adapterId }) {
      const current = await readSelection();
      await config.set({
        id: SELECTION_ID,
        config: selectionConfig,
        data: { ...current, [sizeClass]: adapterId },
      });
    },

    load,
    resolve,
    isConfigured,

    async storedSecretFields({ adapterId }) {
      const adapter = requireAdapter({ adapterId });
      return storedSecretFieldsOf({
        schema: adapter.config.schema,
        data: await load({ adapterId }),
      });
    },

    async view({ adapterId }) {
      const adapter = requireAdapter({ adapterId });
      const redacted = await config.getRedacted({
        id: adapterConfigId({ adapterId }),
        config: adapter.config,
      });
      return redacted as Record<string, unknown> | undefined;
    },

    async save({ adapterId, input, authorize }) {
      const adapter = requireAdapter({ adapterId });
      const { schema } = adapter.config;
      const stored = await load({ adapterId });
      await authorize?.({ schema, stored, incoming: input });
      const merged = mergeAdapterInput({ schema, stored, input });
      const parsed = adapter.config.safeValidate(merged);
      if (!parsed.success) {
        throw new AdapterConfigError({
          message: parsed.error.issues
            .map(
              (issue) =>
                `${issue.path.join(".") || "settings"}: ${issue.message}`,
            )
            .join("; "),
        });
      }
      await config.set({
        id: adapterConfigId({ adapterId }),
        config: adapter.config,
        data: parsed.data,
        complete: true,
      });
    },

    async candidate({ adapterId, input, authorize }) {
      const adapter = requireAdapter({ adapterId });
      const { schema } = adapter.config;
      const stored = await load({ adapterId });
      if (input) await authorize?.({ schema, stored, incoming: input });
      const merged = input
        ? mergeAdapterInput({ schema, stored, input })
        : (stored ?? {});
      const parsed = adapter.config.safeValidate(merged);
      if (!parsed.success) {
        throw new AdapterConfigError({
          message: parsed.error.issues
            .map(
              (issue) =>
                `${issue.path.join(".") || "settings"}: ${issue.message}`,
            )
            .join("; "),
        });
      }
      return parsed.data;
    },

    /** Boot step: read every saved config once (see `healStoredConfigs`). */
    async heal({ advisoryLock, logger }) {
      await healStoredConfigs({
        owner: "storage",
        configService: config,
        configs: registry.list().map((adapter) => ({
          id: adapterConfigId({ adapterId: adapter.id }),
          config: adapter.config,
        })),
        advisoryLock,
        logger,
      });
    },

    async migrateLegacyIds() {
      const result: MigratedLegacyIds = {
        renamedSettings: [],
        rewrittenSelections: [],
      };
      const adapters = registry.list();

      const existing = new Set(await config.list());
      for (const adapter of adapters) {
        const legacy = legacyIdOf({ adapterId: adapter.id });
        if (legacy === undefined) continue;
        const from = adapterConfigId({ adapterId: legacy });
        const to = adapterConfigId({ adapterId: adapter.id });
        // Both present: the qualified row wins and the old one is left alone.
        if (!existing.has(from) || existing.has(to)) continue;
        const saved = await config.get({ id: from, config: adapter.config });
        if (saved === undefined) continue;
        // Copy first, delete second: a crash between the two leaves both rows,
        // and the next run sees the qualified one and stops.
        await config.set({ id: to, config: adapter.config, data: saved });
        await config.delete({ id: from });
        result.renamedSettings.push({ from, to });
      }

      const selection = await readSelection();
      const next = { ...selection };
      for (const sizeClass of ["small", "large"] as const) {
        const chosen = selection[sizeClass];
        if (chosen === null || registry.get(chosen)) continue;
        const matches = adapters.filter(
          (adapter) => legacyIdOf({ adapterId: adapter.id }) === chosen,
        );
        // Only an unambiguous match is rewritten: two adapters sharing a local
        // id leave the choice for an administrator to make again.
        const [only] = matches;
        if (matches.length !== 1 || only === undefined) continue;
        next[sizeClass] = only.id;
        result.rewrittenSelections.push({
          sizeClass,
          from: chosen,
          to: only.id,
        });
      }
      if (result.rewrittenSelections.length > 0) {
        await config.set({
          id: SELECTION_ID,
          config: selectionConfig,
          data: next,
        });
      }
      return result;
    },
  };
}
