import { z } from "zod";
import { type ConfigService } from "@checkstack/backend-api";
import { migrationChain, Versioned } from "@checkstack/common";
import { IdentityDiscoverySchema } from "@checkstack/notification-common";

/**
 * Platform-owned identity settings of ONE personal channel (stored through the
 * ConfigService as `strategy.<id>.identity`): how suggestions are found, the
 * Test sign-in result, the last directory sync, and the one-time upgrade
 * markers. Separate from the strategy's own config so every personal channel
 * gets the same admin surface.
 */
export const IdentitySettingsSchema = z.object({
  discovery: IdentityDiscoverySchema.default({ mode: "email", vouch: false }),
  login: z
    .object({
      status: z.enum(["untested", "available", "unavailable"]).default("untested"),
      reason: z.string().max(1000).optional(),
      checkedAt: z.string().optional(),
      /** The client id / discovery URL the passing test used; a change invalidates it. */
      testedClientId: z.string().max(500).optional(),
      testedDiscoveryUrl: z.string().max(2048).optional(),
      probe: z
        .enum(["unknown", "oauth-server", "no-oauth-server", "unreachable"])
        .default("unknown"),
    })
    .default({ status: "untested", probe: "unknown" }),
  lastSync: z
    .object({
      at: z.string(),
      ok: z.boolean(),
      error: z.string().max(1000).optional(),
      notFound: z.number().int().min(0).default(0),
      conflicts: z
        .array(
          z.object({
            addressKey: z.string(),
            address: z.string(),
            userIds: z.array(z.string()).max(50),
          }),
        )
        .max(50)
        .default([]),
    })
    .optional(),
  /** Saved addresses of the old release were turned into identities. */
  legacyImportedAt: z.string().optional(),
  /** The one-time upgrade check against the directory finished. */
  legacyValidatedAt: z.string().optional(),
});
export type IdentitySettings = z.infer<typeof IdentitySettingsSchema>;

const identitySettingsConfig = new Versioned({
  version: 1,
  schema: IdentitySettingsSchema,
  migrations: migrationChain<z.input<typeof IdentitySettingsSchema>>(),
});

const identitySettingsId = (strategyId: string): string =>
  `strategy.${strategyId}.identity`;

export interface IdentitySettingsStore {
  get(strategyId: string): Promise<IdentitySettings>;
  /** Read-modify-write; the update receives the current value. */
  update(
    strategyId: string,
    change: (current: IdentitySettings) => IdentitySettings,
  ): Promise<IdentitySettings>;
  /** Whether settings were ever stored (a fresh channel has none). */
  exists(strategyId: string): Promise<boolean>;
}

export function createIdentitySettingsStore({
  configService,
}: {
  configService: ConfigService;
}): IdentitySettingsStore {
  const read = async (strategyId: string): Promise<IdentitySettings | undefined> =>
    configService.get({
      id: identitySettingsId(strategyId),
      config: identitySettingsConfig,
    });
  return {
    async get(strategyId) {
      return (await read(strategyId)) ?? IdentitySettingsSchema.parse({});
    },
    async update(strategyId, change) {
      const current = (await read(strategyId)) ?? IdentitySettingsSchema.parse({});
      const next = IdentitySettingsSchema.parse(change(current));
      await configService.set({
        id: identitySettingsId(strategyId),
        config: identitySettingsConfig,
        data: next,
      });
      return next;
    },
    async exists(strategyId) {
      return (await read(strategyId)) !== undefined;
    },
  };
}

/**
 * The effective sign-in status: a passing test counts only for the client id
 * and discovery URL it ran with.
 */
export function effectiveLoginStatus({
  settings,
  spec,
}: {
  settings: IdentitySettings;
  spec: { clientId: string; discoveryUrl: string } | undefined;
}): "untested" | "available" | "unavailable" | "not-configured" {
  if (!spec) return "not-configured";
  const { login } = settings;
  if (
    login.testedClientId !== spec.clientId ||
    login.testedDiscoveryUrl !== spec.discoveryUrl
  ) {
    return "untested";
  }
  return login.status;
}
