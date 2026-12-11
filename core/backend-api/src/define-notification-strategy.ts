/**
 * The registry boundary for notification strategies. A typed
 * `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig>` is checked here
 * with its full generics and erased to the form the registry stores: every
 * function of the erased form takes the configs as `unknown` and parses them
 * through the strategy's own versioned schemas before the typed function runs.
 * So the platform never hands a strategy a config it did not validate, and no
 * code casts a strategy (or its configs) to an erased generic.
 */
import { z } from "zod";
import { parseStoredConfig, type Versioned } from "./config-versioning";
import type {
  ErasedNotificationStrategy,
  NotificationStrategy,
  NotificationTeamDestination,
  StrategyOAuthConfig,
} from "./notification-strategy";

/** Which of a strategy's stored values failed to parse. */
export type NotificationConfigKind = "strategy" | "user" | "layout" | "team";

/** A stored strategy, layout, user config or team address does not match the strategy's schema. */
export class NotificationConfigInvalidError extends Error {
  constructor({
    strategyId,
    kind,
    issues,
  }: {
    strategyId: string;
    kind: NotificationConfigKind;
    issues: string;
  }) {
    super(
      `Invalid ${kind} config for notification strategy ${strategyId}: ${issues}`,
    );
    this.name = "NotificationConfigInvalidError";
  }
}

/**
 * Parse one config through its versioned schema. Bound violations of a value
 * stored before a limit was tightened are tolerated (`parseStoredConfig`); any
 * other mismatch throws {@link NotificationConfigInvalidError}, naming field
 * paths and zod messages only (never the credential-bearing values).
 */
export function parseNotificationConfig<T>({
  versioned,
  raw,
  strategyId,
  kind,
}: {
  versioned: Versioned<T>;
  raw: unknown;
  strategyId: string;
  kind: NotificationConfigKind;
}): T {
  try {
    return parseStoredConfig({ schema: versioned.schema, data: raw });
  } catch (error) {
    if (error instanceof z.ZodError) {
      const issues = error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      throw new NotificationConfigInvalidError({ strategyId, kind, issues });
    }
    throw error;
  }
}

/**
 * Check a strategy definition with its full config types and return the erased
 * form the registry stores. `notificationStrategyExtensionPoint.register` calls
 * this for you; call it yourself only to register into a registry directly
 * (tests).
 */
export function defineNotificationStrategy<
  TConfig,
  TUserConfig = undefined,
  TLayoutConfig = undefined,
  TTeamAddress = undefined,
>(
  strategy: NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress>,
): ErasedNotificationStrategy {
  const {
    send,
    sendDigest,
    interactions,
    oauth,
    team,
    config,
    userConfig,
    layoutConfig,
    ...metadata
  } = strategy;
  const strategyId = strategy.id;

  const parseConfig = (raw: unknown): TConfig =>
    parseNotificationConfig({ versioned: config, raw, strategyId, kind: "strategy" });
  // A user / layout config is optional: absent stays absent.
  const parseUserConfig = (raw: unknown): TUserConfig | undefined =>
    userConfig && raw !== undefined
      ? parseNotificationConfig({ versioned: userConfig, raw, strategyId, kind: "user" })
      : undefined;
  const parseLayoutConfig = (raw: unknown): TLayoutConfig | undefined =>
    layoutConfig && raw !== undefined
      ? parseNotificationConfig({
          versioned: layoutConfig,
          raw,
          strategyId,
          kind: "layout",
        })
      : undefined;

  const erased: ErasedNotificationStrategy = {
    ...metadata,
    config,
    userConfig,
    layoutConfig,
    definition: strategy,
    send: async (context) =>
      send.call(strategy, {
        ...context,
        strategyConfig: parseConfig(context.strategyConfig),
        userConfig: parseUserConfig(context.userConfig),
        layoutConfig: parseLayoutConfig(context.layoutConfig),
      }),
  };

  if (sendDigest) {
    erased.sendDigest = async (context) =>
      sendDigest.call(strategy, {
        ...context,
        strategyConfig: parseConfig(context.strategyConfig),
        userConfig: parseUserConfig(context.userConfig),
        layoutConfig: parseLayoutConfig(context.layoutConfig),
      });
  }

  if (interactions) {
    erased.interactions = {
      handle: async ({ strategyConfig, ...args }) =>
        interactions.handle({ ...args, strategyConfig: parseConfig(strategyConfig) }),
      // Buttons render only for a channel whose config is valid.
      isEnabled: ({ strategyConfig }) => {
        let parsed: TConfig;
        try {
          parsed = parseConfig(strategyConfig);
        } catch {
          return false;
        }
        return interactions.isEnabled({ strategyConfig: parsed });
      },
    };
  }

  if (team) {
    erased.team = eraseTeamDestination({ team, parseConfig, strategyId });
  }

  if (oauth) {
    const erasedOAuth: StrategyOAuthConfig<unknown> = {
      ...oauth,
      clientId: (raw) => oauth.clientId(parseConfig(raw)),
      clientSecret: (raw) => oauth.clientSecret(parseConfig(raw)),
      authorizationUrl: (raw) => oauth.authorizationUrl(parseConfig(raw)),
      tokenUrl: (raw) => oauth.tokenUrl(parseConfig(raw)),
    };
    erased.oauth = erasedOAuth;
  }

  return erased;
}

/**
 * The erased form of a strategy's team support: every function takes the
 * stored address as `unknown` and parses it through the strategy's own
 * versioned address schema first.
 */
function eraseTeamDestination<TConfig, TUserConfig, TTeamAddress>({
  team,
  parseConfig,
  strategyId,
}: {
  team: NotificationTeamDestination<TConfig, TUserConfig, TTeamAddress>;
  parseConfig: (raw: unknown) => TConfig;
  strategyId: string;
}): NotificationTeamDestination<unknown, unknown, unknown> {
  const parseAddress = (raw: unknown): TTeamAddress =>
    parseNotificationConfig({ versioned: team.address, raw, strategyId, kind: "team" });
  const { list } = team;
  return {
    address: team.address,
    instructions: team.instructions,
    describe: ({ address }) => team.describe({ address: parseAddress(address) }),
    toRecipient: ({ address }) => team.toRecipient({ address: parseAddress(address) }),
    ...(list
      ? {
          list: async ({ strategyConfig, query, logger }) =>
            list({ strategyConfig: parseConfig(strategyConfig), query, logger }),
        }
      : {}),
  };
}
