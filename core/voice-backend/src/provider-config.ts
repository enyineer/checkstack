import { ORPCError } from "@orpc/server";
import {
  mergeConfigSecrets,
  storedSecretFieldsOf,
  healStoredConfigs,
  type AdvisoryLockService,
  type ConfigService,
} from "@checkstack/backend-api";
import {
  parseQualifiedId,
  resolveText,
  Versioned,
  type Logger,
  toJsonSchema,
} from "@checkstack/common";
import { z } from "zod";
import type { AuthorizeSettings } from "@checkstack/secrets-backend-api";
import type { VoiceProvider } from "@checkstack/voice-backend-api";
import type { ProviderRegistry } from "./provider-registry";

const ACTIVE_ID = "active-provider";
const activeSchema = z.object({ providerId: z.string().max(64) });
const activeConfig = new Versioned({ version: 1, schema: activeSchema });

const configId = ({ providerId }: { providerId: string }) =>
  `provider.${providerId}`;
/** The provider's own versioned config: the stored envelope carries its version, migrations run on read. */
const versionedOf = ({ provider }: { provider: VoiceProvider }) =>
  provider.config as Versioned<Record<string, unknown>>;

/**
 * What a save stores: the submitted settings, which are complete. Only a secret
 * cannot be read back, so a blank or absent one keeps its stored value, at any
 * depth, and the clear sentinel removes it. Any other blank field is empty.
 */
export function mergeProviderInput({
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
 * Provider settings: one stored config per provider (secrets encrypted by the
 * config service) and the active-provider pointer. All state is in Postgres,
 * so every pod sees the same provider.
 */
export function createProviderConfigService({
  config,
  registry,
}: {
  config: ConfigService;
  registry: ProviderRegistry;
}) {
  const requireProvider = ({
    providerId,
  }: {
    providerId: string;
  }): VoiceProvider => {
    const provider = registry.get(providerId);
    if (!provider)
      throw new ORPCError("NOT_FOUND", {
        message: "This phone provider is not installed.",
      });
    return provider;
  };

  async function load({
    providerId,
  }: {
    providerId: string;
  }): Promise<Record<string, unknown> | undefined> {
    const provider = requireProvider({ providerId });
    return config.get({
      id: configId({ providerId }),
      config: versionedOf({ provider }),
    });
  }

  return {
    /**
     * Rewrite the saved settings that still name a provider by its bare id
     * (`sip`) to the qualified id (`voice-sip.sip`): the `provider.<id>` rows and
     * the active-provider pointer. Run once every provider plugin has
     * registered (`afterPluginsReady`). A plugin migration cannot reach the
     * platform config table these rows live in, so the SQL migration covers only
     * the voice tables. Idempotent and safe on every pod at once: a row is
     * copied before the old one is deleted, and a qualified row that already
     * exists wins.
     */
    async migrateLegacyIds(): Promise<{
      renamed: Array<{ from: string; to: string }>;
      activeRewrittenTo?: string;
    }> {
      const renamed: Array<{ from: string; to: string }> = [];
      const existing = new Set(await config.list());
      const providers = registry.list();
      for (const provider of providers) {
        const legacy = parseQualifiedId({ id: provider.id })?.localId;
        if (legacy === undefined) continue;
        const from = configId({ providerId: legacy });
        const to = configId({ providerId: provider.id });
        if (!existing.has(from) || existing.has(to)) continue;
        const saved = await config.get({
          id: from,
          config: versionedOf({ provider }),
        });
        if (saved === undefined) continue;
        await config.set({
          id: to,
          config: versionedOf({ provider }),
          data: saved,
        });
        await config.delete({ id: from });
        renamed.push({ from, to });
      }
      const active = await config.get({ id: ACTIVE_ID, config: activeConfig });
      let activeRewrittenTo: string | undefined;
      if (active && !registry.get(active.providerId)) {
        const matches = providers.filter(
          (provider) =>
            parseQualifiedId({ id: provider.id })?.localId ===
            active.providerId,
        );
        const [only] = matches;
        // Only an unambiguous match is rewritten.
        if (matches.length === 1 && only) {
          await config.set({
            id: ACTIVE_ID,
            config: activeConfig,
            data: { providerId: only.id },
          });
          activeRewrittenTo = only.id;
        }
      }
      return { renamed, ...(activeRewrittenTo ? { activeRewrittenTo } : {}) };
    },

/** Boot step: read every saved config once (see `healStoredConfigs`). */
    async heal({
      advisoryLock,
      logger,
    }: {
      advisoryLock: Pick<AdvisoryLockService, "tryAcquire">;
      logger: Pick<Logger, "debug">;
    }): Promise<void> {
      await healStoredConfigs({
        owner: "voice",
        configService: config,
        configs: registry.list().map((provider) => ({
          id: configId({ providerId: provider.id }),
          config: versionedOf({ provider }),
        })),
        advisoryLock,
        logger,
      });
    },

    async getActiveId(): Promise<string | undefined> {
      const stored = await config.get({ id: ACTIVE_ID, config: activeConfig });
      return stored && registry.get(stored.providerId)
        ? stored.providerId
        : undefined;
    },

    async setActive({ providerId }: { providerId: string }): Promise<void> {
      requireProvider({ providerId });
      await config.set({
        id: ACTIVE_ID,
        config: activeConfig,
        data: { providerId },
      });
    },

    load,

    /** Saved settings, or the schema's defaults when it accepts an empty config. */
    async isConfigured({
      providerId,
    }: {
      providerId: string;
    }): Promise<boolean> {
      const provider = requireProvider({ providerId });
      const stored = await load({ providerId });
      return stored !== undefined || provider.config.safeValidate({}).success;
    },

    /** The config a call should run with: stored, else the schema's defaults. */
    async resolve({ providerId }: { providerId: string }): Promise<unknown> {
      const provider = requireProvider({ providerId });
      const stored = await load({ providerId });
      if (stored) return stored;
      const defaults = provider.config.safeValidate({});
      if (defaults.success) return defaults.data;
      throw new ORPCError("PRECONDITION_FAILED", {
        message: `The ${resolveText(provider.label)} provider is not configured yet.`,
      });
    },

    async view({ providerId }: { providerId: string }) {
      const provider = requireProvider({ providerId });
      const redacted = await config.getRedacted({
        id: configId({ providerId }),
        config: versionedOf({ provider }),
      });
      const schema = toJsonSchema(provider.config.schema);
      return {
        providerId,
        displayName: resolveText(provider.label),
        schema,
        ...(redacted ? { config: redacted as Record<string, unknown> } : {}),
        storedSecretFields: storedSecretFieldsOf({
          schema: provider.config.schema,
          data: await load({ providerId }),
        }),
      };
    },

    async save({
      providerId,
      input,
      authorize,
    }: {
      providerId: string;
      input: Record<string, unknown>;
      authorize?: AuthorizeSettings;
    }): Promise<void> {
      const provider = requireProvider({ providerId });
      const { schema } = provider.config;
      const stored = await load({ providerId });
      await authorize?.({ schema, stored, incoming: input });
      const merged = mergeProviderInput({ schema, stored, input });
      const parsed = provider.config.safeValidate(merged);
      if (!parsed.success) {
        throw new ORPCError("BAD_REQUEST", {
          message: parsed.error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        });
      }
      await config.set({
        id: configId({ providerId }),
        config: versionedOf({ provider }),
        data: parsed.data as Record<string, unknown>,
        complete: true,
      });
    },
  };
}
export type ProviderConfigService = ReturnType<
  typeof createProviderConfigService
>;
