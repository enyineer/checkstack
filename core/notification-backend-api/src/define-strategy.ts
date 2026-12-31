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
import { parseStoredConfig, type Versioned } from "@checkstack/common";
import { ChannelFilterSchema } from "@checkstack/notification-common";
import type {
  ErasedNotificationStrategy,
  NotificationDeliveryResult,
  NotificationStrategy,
  NotificationTeamDestination,
  ResolvedNotificationChannelCapabilities,
  StrategyOAuthConfig,
} from "./strategy";
import type { NotificationPersonalChannel } from "./identity";

/** Which of a strategy's stored values failed to parse. */
export type NotificationConfigKind = "strategy" | "user" | "layout" | "team";

/**
 * A stored strategy, layout, user config or team address does not match the strategy's schema.
 *
 * @public Thrown when a stored channel config no longer parses; a strategy's tests
 * check for it.
 */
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
 * Longest one `send` or `sendDigest` may take. A channel sets its own, shorter
 * request timeouts; this one is the backstop, because a page waits for its sends
 * before the next escalation level is timed.
 */
export const NOTIFICATION_SEND_TIMEOUT_MS = 75_000;

/** The result of `send`, or a retryable failure when it takes too long. */
async function withinSendTimeout({
  send,
}: {
  send: Promise<NotificationDeliveryResult>;
}): Promise<NotificationDeliveryResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<NotificationDeliveryResult>((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          ok: false,
          failure: "retryable",
          error: `The channel did not answer within ${NOTIFICATION_SEND_TIMEOUT_MS / 1000} seconds`,
        }),
      NOTIFICATION_SEND_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([send, timedOut]);
  } finally {
    clearTimeout(timer);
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
  TPersonalAddress = unknown,
>(
  strategy: NotificationStrategy<
    TConfig,
    TUserConfig,
    TLayoutConfig,
    TTeamAddress,
    TPersonalAddress
  >,
): ErasedNotificationStrategy {
  const {
    send,
    sendDigest,
    interactions,
    oauth,
    team,
    personal,
    config,
    userConfig,
    layoutConfig,
    testConnection,
    onConfigChanged,
    dispose,
    capabilities: declared,
    contactResolution,
    ...metadata
  } = strategy;
  const strategyId = strategy.id;
  // The type already ties these together; this guards a strategy built
  // through a cast or from untyped (JavaScript, JSON) input.
  if (contactResolution.type === "identity" && !personal) {
    throw new Error(
      `Notification strategy ${strategyId} resolves contacts by identity but declares no \`personal\` address`,
    );
  }
  if (contactResolution.type === "oauth-link" && !oauth) {
    throw new Error(
      `Notification strategy ${strategyId} resolves contacts by OAuth link but declares no \`oauth\` config`,
    );
  }
  if (!strategy.messageFormat?.id) {
    throw new Error(
      `Notification strategy ${strategyId} declares no \`messageFormat\` (use markdownMessageFormat, plainTextMessageFormat, htmlMessageFormat or your own)`,
    );
  }
  if (strategy.defaultFilter !== undefined) {
    const parsed = ChannelFilterSchema.safeParse(strategy.defaultFilter);
    if (!parsed.success) {
      throw new Error(
        `Notification strategy ${strategyId} declares an invalid \`defaultFilter\`: ${parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
          .join("; ")}`,
      );
    }
  }
  const capabilities = resolveChannelCapabilities({
    strategyId,
    declared,
    members: {
      digest: sendDigest !== undefined,
      interactions: interactions !== undefined,
      connectionTest: testConnection !== undefined,
      team: team !== undefined,
      personal: personal !== undefined,
      oauth: oauth !== undefined,
    },
  });

  const parseConfig = (raw: unknown): TConfig =>
    parseNotificationConfig({
      versioned: config,
      raw,
      strategyId,
      kind: "strategy",
    });
  // A user / layout config is optional: absent stays absent.
  const parseUserConfig = (raw: unknown): TUserConfig | undefined =>
    userConfig && raw !== undefined
      ? parseNotificationConfig({
          versioned: userConfig,
          raw,
          strategyId,
          kind: "user",
        })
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
    contactResolution,
    capabilities,
    send: async (context) =>
      withinSendTimeout({
        send: send.call(strategy, {
          ...context,
          strategyConfig: parseConfig(context.strategyConfig),
          userConfig: parseUserConfig(context.userConfig),
          layoutConfig: parseLayoutConfig(context.layoutConfig),
        }),
      }),
  };

  if (sendDigest) {
    erased.sendDigest = async (context) =>
      withinSendTimeout({
        send: sendDigest.call(strategy, {
          ...context,
          strategyConfig: parseConfig(context.strategyConfig),
          userConfig: parseUserConfig(context.userConfig),
          layoutConfig: parseLayoutConfig(context.layoutConfig),
        }),
      });
  }

  if (testConnection) {
    erased.testConnection = async ({ config: raw, logger, signal }) =>
      testConnection.call(strategy, {
        config: parseConfig(raw),
        logger,
        signal,
      });
  }

  if (onConfigChanged) {
    erased.onConfigChanged = async ({ config: raw, logger }) =>
      onConfigChanged.call(strategy, { config: parseConfig(raw), logger });
  }

  if (dispose) {
    erased.dispose = () => dispose.call(strategy);
  }

  if (interactions) {
    erased.interactions = {
      handle: async ({ strategyConfig, ...args }) =>
        interactions.handle({
          ...args,
          strategyConfig: parseConfig(strategyConfig),
        }),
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
      scopes: oauth.scopes,
      client: ({ config: raw }) => oauth.client({ config: parseConfig(raw) }),
      endpoints: ({ config: raw }) =>
        oauth.endpoints({ config: parseConfig(raw) }),
      parseTokenResponse: (args) => oauth.parseTokenResponse(args),
    };
    erased.oauth = erasedOAuth;
  }

  if (personal) {
    erased.personal = erasePersonal({ personal, parseConfig });
  }

  return erased;
}

/**
 * Resolve a strategy's declared capability flags and check them against the
 * members it implements, in BOTH directions: a flag that names a member with no
 * such member, and a member whose flag is not declared, are both rejected, so
 * the platform can read a flag and trust it.
 */
export function resolveChannelCapabilities({
  strategyId,
  declared,
  members,
}: {
  strategyId: string;
  declared: NotificationStrategy["capabilities"];
  members: Record<
    | "digest"
    | "interactions"
    | "connectionTest"
    | "team"
    | "personal"
    | "oauth",
    boolean
  >;
}): ResolvedNotificationChannelCapabilities {
  for (const [flag, present] of Object.entries(members) as Array<
    [keyof typeof members, boolean]
  >) {
    const flagged = declared?.[flag] === true;
    if (flagged && !present) {
      throw new Error(
        `Notification strategy ${strategyId} declares capabilities.${flag} but implements nothing for it`,
      );
    }
    if (!flagged && present) {
      throw new Error(
        `Notification strategy ${strategyId} implements ${flag} but does not declare capabilities.${flag}: true`,
      );
    }
  }
  const maxBodyLength = declared?.maxBodyLength;
  if (
    maxBodyLength !== undefined &&
    (!Number.isInteger(maxBodyLength) || maxBodyLength <= 0)
  ) {
    throw new Error(
      `Notification strategy ${strategyId} declares capabilities.maxBodyLength ${maxBodyLength}: it must be a positive integer`,
    );
  }
  return {
    digest: members.digest,
    interactions: members.interactions,
    connectionTest: members.connectionTest,
    team: members.team,
    personal: members.personal,
    oauth: members.oauth,
    threads: declared?.threads === true,
    images: declared?.images === true,
    urgentPage: declared?.urgentPage === true,
    requiresPublicBaseUrl: declared?.requiresPublicBaseUrl === true,
    ...(maxBodyLength === undefined ? {} : { maxBodyLength }),
  };
}

/**
 * Erase a typed personal channel: every function parses the config through the
 * strategy's schema and the address through `personal.address` first, so a
 * stored address of an older shape is rejected instead of reaching the plugin.
 */
function erasePersonal<TConfig, TAddress>({
  personal,
  parseConfig,
}: {
  personal: NotificationPersonalChannel<TConfig, TAddress>;
  parseConfig: (raw: unknown) => TConfig;
}): NotificationPersonalChannel<unknown, unknown> {
  const parseAddress = (raw: unknown): TAddress => personal.address.parse(raw);
  const { login, directory, legacy, key } = personal;
  const erased: NotificationPersonalChannel<unknown, unknown> = {
    address: personal.address,
    inputHint: personal.inputHint,
    describe: ({ address }) =>
      personal.describe({ address: parseAddress(address) }),
    contact: ({ address }) =>
      personal.contact({ address: parseAddress(address) }),
    parseInput: ({ input, config }) =>
      personal.parseInput({ input, config: parseConfig(config) }),
  };
  if (key) {
    erased.key = ({ address }) => key({ address: parseAddress(address) });
  }
  if (login) {
    erased.login = ({ config }) => login({ config: parseConfig(config) });
  }
  if (directory) {
    erased.directory = {
      fields: directory.fields,
      emailField: directory.emailField,
      customField: directory.customField,
      list: ({ config, ...args }) =>
        directory.list({ ...args, config: parseConfig(config) }),
      lookup: ({ config, address, ...args }) =>
        directory.lookup({
          ...args,
          config: parseConfig(config),
          address: parseAddress(address),
        }),
    };
  }
  if (legacy) {
    const { fromUserConfig, guess } = legacy;
    erased.legacy = {
      ...(fromUserConfig
        ? {
            fromUserConfig: ({ userConfig, config }) =>
              fromUserConfig({ userConfig, config: parseConfig(config) }),
          }
        : {}),
      ...(guess
        ? {
            guess: ({ email, config }) =>
              guess({ email, config: parseConfig(config) }),
          }
        : {}),
    };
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
    parseNotificationConfig({
      versioned: team.address,
      raw,
      strategyId,
      kind: "team",
    });
  const { list, canList } = team;
  return {
    address: team.address,
    instructions: team.instructions,
    describe: ({ address }) =>
      team.describe({ address: parseAddress(address) }),
    toRecipient: ({ address }) =>
      team.toRecipient({ address: parseAddress(address) }),
    ...(list
      ? {
          list: async ({ strategyConfig, query, logger }) =>
            list({
              strategyConfig: parseConfig(strategyConfig),
              query,
              logger,
            }),
        }
      : {}),
    ...(canList
      ? {
          canList: ({ strategyConfig }) =>
            canList({ strategyConfig: parseConfig(strategyConfig) }),
        }
      : {}),
  };
}
