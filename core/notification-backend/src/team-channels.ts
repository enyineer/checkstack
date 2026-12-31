import { resolveNotificationInstructions } from "@checkstack/notification-backend-api";
import { buildDigestPlainPayload, type ErasedNotificationSendContext, type NotificationDeliveryResult, type NotificationDigest, type NotificationPayload, type NotificationStrategyRegistry, type RegisteredNotificationStrategy, validateWebhookUrl } from "@checkstack/notification-backend-api";
import { createHash } from "node:crypto";
import { and, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import {
  healStoredConfigs,
  mergeConfigSecrets,
  redactConfigSecrets,
  storedSecretFieldsOf,
  type AdvisoryLockService,
  type ConfigService,
  type SafeDatabase,
  type VerificationService,
} from "@checkstack/backend-api";
import {
  extractErrorMessage,
  resolveOptionalText,
  resolveText,
  type InferClient,
  toJsonSchema,
  type Logger,
  SECRET_CLEAR_SENTINEL,
  type Versioned,
  unknownName,
  noLongerExistsText,
} from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import type { CachedScope } from "@checkstack/cache-utils";
import {
  TEAM_CHANNEL_SENDS_PER_MINUTE,
  TEAM_CHANNEL_VERIFICATION_PURPOSE,
  bodyWithTimes,
  type ConfirmTeamChannelResult,
  type FollowImportance,
  type FollowSubject,
  type NotificationDetails,
  type TeamChannel,
  type TeamChannelCodeResult,
  type TeamChannelSchedule,
  type TeamChannelStrategy,
  type TeamDestinationOption,
} from "@checkstack/notification-common";
import { assertKeptSecretsStayWithDestination } from "@checkstack/secrets-backend-api";
import { enabledStrategies } from "./channel-state";
import { mapWithConcurrency } from "./concurrency";
import * as schema from "./schema";
import type { StrategyService } from "./strategy-service";
import { prepareAckParams } from "./ack-params";
import {
  planRetry,
  type DeliveryRetry,
  type EnqueueDeliveryRetry,
} from "./delivery-retry";
import { publicBaseUrl } from "./public-base-url";
import type { NotificationResourceAccessResolver } from "@checkstack/notification-backend-api";
import {
  filterByAlertTypeRules,
  filterTeamRecipientsByReadAccess,
  resolveTeamFollowRecipients,
} from "./follow-engine";
import {
  canManageTeamChannels,
  canViewTeamChannels,
  teamChannelCallerOf,
  type TeamChannelVerdict,
} from "./team-channel-access";
import { decideDelivery, type QuietHoursSettings, type ChannelDeliveryPrefs } from "./delivery-schedule";
import type { DigestStore, HeldItem } from "./delivery-stores";
import { INTERACTION_ACTION_TTL_MS, type InteractionStore } from "./interaction-stores";
import type { AcknowledgeActionRegistry } from "./acknowledge-actions";
import type { DigestDeliveryOutcome, FanOutAcknowledge } from "./external-delivery";

/** The auth S2S procedures team channels need (a trusted service client). */
export type TeamChannelAuthClient = Pick<
  InferClient<typeof AuthApi>,
  "isManagerOfTeam" | "filterTeamsVouchedByManagers"
>;

/** One problem with a team channel draft, with where it is and how to fix it. */
export interface TeamChannelIssue {
  path: string;
  message: string;
}

/** A validated draft: everything `create` stores. */
export interface ValidTeamChannelDraft {
  strategy: RegisteredNotificationStrategy;
  /** The address as stored (`{ version, data }`). */
  address: { version: number; data: unknown };
  destination: string;
}

/** Window of the per-team code limit. */
const SEND_WINDOW_MS = 60_000;
/** Team delivery log kept this long. */
export const TEAM_DELIVERY_RETENTION_MS = 30 * 24 * 3_600_000;

type ContextUser = Parameters<typeof teamChannelCallerOf>[0];

function badRequest(issues: TeamChannelIssue[]): ORPCError<"BAD_REQUEST", unknown> {
  return new ORPCError("BAD_REQUEST", {
    message: issues.map((i) => `${i.path}: ${i.message}`).join("; "),
  });
}

function logReadCheckError({ logger, error }: { logger: Logger; error: unknown }): void {
  logger.error(
    `[team-channels] read check failed (failing closed): ${extractErrorMessage(error)}`,
  );
}

/** Fingerprint of an address, so a code confirms only the address it went to. */
export function addressFingerprint(address: unknown): string {
  return createHash("sha256").update(JSON.stringify(address)).digest("hex").slice(0, 32);
}

/** Config-store id of a team channel's address (secrets encrypted at rest). */
export function teamChannelAddressConfigId(channelId: string): string {
  return `team-channel-address:${channelId}`;
}

/** Every string in `value` that looks like an http(s) URL (for the egress check). */
export function urlsIn(value: unknown): string[] {
  if (typeof value === "string") {
    return /^https?:\/\//i.test(value) ? [value] : [];
  }
  if (Array.isArray(value)) return value.flatMap((v) => urlsIn(v));
  if (value && typeof value === "object") {
    return Object.values(value).flatMap((v) => urlsIn(v));
  }
  return [];
}

/**
 * The recipient id of a team channel in the shared person-delivery machinery
 * (held digest items, Acknowledge button handles). Never a real user id: user
 * ids carry no `:`.
 */
export function teamChannelRecipient(channelId: string): string {
  return `${TEAM_CHANNEL_RECIPIENT_PREFIX}${channelId}`;
}
export const TEAM_CHANNEL_RECIPIENT_PREFIX = "team-channel:";

/** The team channel id behind a recipient id, or undefined for a person. */
export function teamChannelIdOfRecipient(recipient: string): string | undefined {
  return recipient.startsWith(TEAM_CHANNEL_RECIPIENT_PREFIX)
    ? recipient.slice(TEAM_CHANNEL_RECIPIENT_PREFIX.length)
    : undefined;
}

/** `error_message` of a delivery that was claimed and has no outcome yet. */
const PENDING_DELIVERY = "pending";
/** A claim without an outcome for this long belongs to a pod that is gone. */
const PENDING_DELIVERY_LEASE_MS = 2 * 60_000;
/** Channels one alert is sent to at the same time. */
const CHANNEL_CONCURRENCY = 5;

type TeamChannelRow = typeof schema.notificationTeamChannels.$inferSelect;

/** A channel row's schedule as the contract shapes it. */
export function scheduleOfRow(row: TeamChannelRow): TeamChannelSchedule {
  return {
    mode: row.deliveryMode,
    dailyAt: row.dailyAt,
    quietHours: {
      enabled: row.quietHoursEnabled,
      timeZone: row.timeZone,
      start: row.quietStart,
      end: row.quietEnd,
      criticalBypass: row.criticalBypass,
    },
  };
}

/** The columns a contract schedule is stored in. */
export function scheduleColumns(
  schedule: TeamChannelSchedule,
): Pick<
  TeamChannelRow,
  | "deliveryMode"
  | "dailyAt"
  | "timeZone"
  | "quietHoursEnabled"
  | "quietStart"
  | "quietEnd"
  | "criticalBypass"
> {
  return {
    deliveryMode: schedule.mode,
    dailyAt: schedule.dailyAt,
    timeZone: schedule.quietHours.timeZone,
    quietHoursEnabled: schedule.quietHours.enabled,
    quietStart: schedule.quietHours.start,
    quietEnd: schedule.quietHours.end,
    criticalBypass: schedule.quietHours.criticalBypass,
  };
}

/** The person-delivery scheduler's inputs for one team channel. */
export function deliverySettingsOfRow(row: TeamChannelRow): {
  quiet: QuietHoursSettings;
  channel: ChannelDeliveryPrefs;
} {
  return {
    quiet: {
      timeZone: row.timeZone,
      quietHoursEnabled: row.quietHoursEnabled,
      quietStart: row.quietStart,
      quietEnd: row.quietEnd,
      criticalBypass: row.criticalBypass,
    },
    // A team channel's quiet window is its own, so it always applies.
    channel: { mode: row.deliveryMode, dailyAt: row.dailyAt, respectQuietHours: true },
  };
}

/** Throw the RPC error a non-allowed verdict stands for. */
function throwVerdict({
  verdict,
  teamId,
  message,
}: {
  verdict: TeamChannelVerdict;
  teamId: string;
  message: string;
}): void {
  if (verdict === "forbidden") throw new ORPCError("FORBIDDEN", { message });
  if (verdict === "team-not-found") {
    throw new ORPCError("NOT_FOUND", {
      message: noLongerExistsText({ thing: "team" }),
      data: { teamId },
    });
  }
}

/** An address as the config record the secret helpers walk. */
const asAddress = (value: unknown): Record<string, unknown> =>
  z.record(z.string(), z.unknown()).parse(value);

/**
 * The copy of the address the row keeps, without what the CURRENT schema calls
 * secret: the row is as old as its last save. Nothing for a channel type that
 * is not installed, because nobody knows which of its fields are secret.
 */
function redactedAddressOf({
  row,
  strategy,
}: {
  row: Pick<TeamChannelRow, "address">;
  strategy: RegisteredNotificationStrategy | undefined;
}): Record<string, unknown> {
  const parsed = z.record(z.string(), z.unknown()).safeParse(row.address.data);
  if (!parsed.success || !strategy?.team) return {};
  return redactConfigSecrets({ schema: strategy.team.address.schema, data: parsed.data });
}

/** What is wrong with a channel's name, if anything. */
const nameIssues = (name: string): TeamChannelIssue[] => {
  if (name.trim().length === 0) {
    return [{ path: "name", message: "Give the channel a name, e.g. #payments-alerts." }];
  }
  // The database refuses some control characters, and none belongs in a name.
  return /\p{Cc}/u.test(name)
    ? [{ path: "name", message: "Remove the line breaks and control characters from the name." }]
    : [];
};

/**
 * Team channels: storage, the manager check, code verification and delivery
 * of followed notifications the TEAM can read. All state is in Postgres (and
 * the shared cache for the send limit), so every pod decides the same way.
 */
export function createTeamChannelService({
  database,
  logger,
  strategyRegistry,
  strategyService,
  configService,
  authClient,
  verification,
  cacheScope,
  getResourceAccessResolver,
  digests,
  interactions,
  acknowledgeActions,
  buildDigest,
  enqueueRetry,
  lookupFn,
  now = () => new Date(),
}: {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  strategyRegistry: NotificationStrategyRegistry;
  strategyService: StrategyService;
  /**
   * Holds each channel's full address (webhook URLs, signing secrets): secret
   * fields are encrypted like a person's channel settings. The row keeps only
   * the redacted address.
   */
  configService: ConfigService;
  authClient: TeamChannelAuthClient;
  verification: VerificationService;
  cacheScope: Pick<CachedScope, "provider">;
  getResourceAccessResolver: (
    targetTypeId: string,
  ) => NotificationResourceAccessResolver | undefined;
  /** Held items for digests and quiet hours (shared with people). */
  digests: Pick<DigestStore, "insert">;
  /** Acknowledge button handles (shared with people). */
  interactions: Pick<InteractionStore, "createActions">;
  acknowledgeActions: AcknowledgeActionRegistry;
  /** Builds one digest from held items (the person digest builder). */
  buildDigest: (args: { items: HeldItem[]; now: Date }) => NotificationDigest;
  /** Queues another send of a retryable failure; without it a failure is final. */
  enqueueRetry?: EnqueueDeliveryRetry;
  /** DNS lookup for the egress check (tests). */
  lookupFn?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  now?: () => Date;
}) {
  const onReadCheckError = (error: unknown) => logReadCheckError({ logger, error });

  // ─── Authorization ───────────────────────────────────────────────────────

  /** The caller and their relation to the team, looked up once. */
  const lookupTeam = async ({ user, teamId }: { user: ContextUser; teamId: string }) => {
    const caller = teamChannelCallerOf(user);
    const lookup =
      caller.kind === "user"
        ? await authClient.isManagerOfTeam({ userId: caller.userId, teamId })
        : caller.kind === "service"
          ? await authClient.isManagerOfTeam({ userId: "service", teamId })
          : { isManager: false, isMember: false, teamExists: false, teamName: undefined };
    return { caller, lookup };
  };

  /** Throw unless the caller may manage the team; returns the team's name. */
  const authorize = async ({
    user,
    teamId,
  }: {
    user: ContextUser;
    teamId: string;
  }): Promise<{ teamName: string }> => {
    const { caller, lookup } = await lookupTeam({ user, teamId });
    throwVerdict({
      verdict: canManageTeamChannels({
        caller,
        isManager: lookup.isManager,
        teamExists: lookup.teamExists,
      }),
      teamId,
      message: "Only a manager of this team or a notification admin can manage its channels.",
    });
    return { teamName: lookup.teamName ?? unknownName({ thing: "team" }) };
  };

  /** Throw unless the caller may SEE the team's channels (members too). */
  const authorizeView = async ({
    user,
    teamId,
  }: {
    user: ContextUser;
    teamId: string;
  }): Promise<void> => {
    const { caller, lookup } = await lookupTeam({ user, teamId });
    throwVerdict({
      verdict: canViewTeamChannels({
        caller,
        isManager: lookup.isManager,
        isMember: lookup.isMember,
        teamExists: lookup.teamExists,
      }),
      teamId,
      message: "Only members of this team or a notification admin can see its channels.",
    });
  };

  /** What the caller may do with the team's channels (no throw). */
  const accessOf = async ({
    user,
    teamId,
  }: {
    user: ContextUser;
    teamId: string;
  }): Promise<{ canManage: boolean; canView: boolean }> => {
    const { caller, lookup } = await lookupTeam({ user, teamId });
    const canManage =
      canManageTeamChannels({ caller, isManager: lookup.isManager, teamExists: lookup.teamExists }) ===
      "allowed";
    const canView =
      canViewTeamChannels({
        caller,
        isManager: lookup.isManager,
        isMember: lookup.isMember,
        teamExists: lookup.teamExists,
      }) === "allowed";
    return { canManage, canView };
  };

  /** Whether the caller may manage the team (no throw). */
  const canManage = async ({
    user,
    teamId,
  }: {
    user: ContextUser;
    teamId: string;
  }): Promise<boolean> => {
    try {
      await authorize({ user, teamId });
      return true;
    } catch {
      return false;
    }
  };

  const loadChannel = async (id: string) => {
    if (!z.string().uuid().safeParse(id).success) return;
    const [row] = await database
      .select()
      .from(schema.notificationTeamChannels)
      .where(eq(schema.notificationTeamChannels.id, id))
      .limit(1);
    return row;
  };

  /** Load a channel and authorize its team; NOT_FOUND hides other teams' ids. */
  const authorizeChannel = async ({ user, id }: { user: ContextUser; id: string }) => {
    const row = await loadChannel(id);
    if (!row) {
    throw new ORPCError("NOT_FOUND", {
      message: noLongerExistsText({ thing: "team channel" }),
      data: { teamChannelId: id },
    });
  }
    const { teamName } = await authorize({ user, teamId: row.teamId });
    return { row, teamName };
  };

  // ─── Strategies and drafts ───────────────────────────────────────────────

  /** Registered strategies that serve teams, enabled and configured by an admin. */
  const availableStrategies = async (): Promise<RegisteredNotificationStrategy[]> => {
    const serving = strategyRegistry.getStrategies().filter((strategy) => strategy.team);
    const enabled = await enabledStrategies({ strategies: serving, strategyService });
    return enabled.map(({ strategy }) => strategy);
  };

  const listStrategies = async (): Promise<TeamChannelStrategy[]> => {
    const strategies = await availableStrategies();
    const listable = new Map<string, boolean>();
    await Promise.all(
      strategies.map(async (strategy) => {
        listable.set(strategy.qualifiedId, await canListDestinations(strategy));
      }),
    );
    return strategies.flatMap((strategy) => {
      const team = strategy.team;
      if (!team) return [];
      return [
        {
          qualifiedId: strategy.qualifiedId,
          displayName: resolveText(strategy.label),
          description: resolveOptionalText(strategy.description),
          icon: strategy.icon,
          addressSchema: toJsonSchema(team.address.schema),
          instructions: resolveNotificationInstructions({
            instructions: team.instructions,
            publicBaseUrl: publicBaseUrl({ env: process.env }),
          }),
          supportsSearch: listable.get(strategy.qualifiedId) === true,
        },
      ];
    });
  };

  /** Whether the strategy's picker works with its current admin config. */
  const canListDestinations = async (strategy: RegisteredNotificationStrategy): Promise<boolean> => {
    const team = strategy.team;
    if (!team?.list) return false;
    if (!team.canList) return true;
    const strategyConfig = await strategyService.getStrategyConfig({ strategy });
    return strategyConfig !== undefined && team.canList({ strategyConfig });
  };

  const search = async ({
    strategyQualifiedId,
    query,
  }: {
    strategyQualifiedId: string;
    query: string;
  }): Promise<TeamDestinationOption[]> => {
    const strategies = await availableStrategies();
    const strategy = strategies.find(
      (s) => s.qualifiedId === strategyQualifiedId,
    );
    const list = strategy?.team?.list;
    if (!strategy || !list || !(await canListDestinations(strategy))) return [];
    const strategyConfig = await strategyService.getStrategyConfig({ strategy });
    let options: Awaited<ReturnType<typeof list>>;
    try {
      options = await list({ strategyConfig, query, logger });
    } catch (error) {
      logger.warn(
        `[team-channels] ${strategy.qualifiedId} could not list destinations: ${extractErrorMessage(error)}`,
      );
      return [];
    }
    return options.flatMap((option) => {
      const address = z.record(z.string(), z.unknown()).safeParse(option.address);
      return address.success
        ? [
            {
              address: address.data,
              label: resolveText(option.label),
              description: resolveOptionalText(option.description),
            },
          ]
        : [];
    });
  };

  /**
   * Validate a whole draft against the live registries: the strategy exists,
   * is enabled, serves teams; the address matches its schema; every URL in it
   * passes the egress guard; the name is set. Returns EVERY issue at once.
   */
  const validateDraft = async ({
    strategyQualifiedId,
    name,
    address,
  }: {
    strategyQualifiedId: string;
    name: string;
    address: unknown;
  }): Promise<
    { ok: true; draft: ValidTeamChannelDraft } | { ok: false; issues: TeamChannelIssue[] }
  > => {
    const issues = nameIssues(name);
    const registered = strategyRegistry.getStrategy({ qualifiedId: strategyQualifiedId });
    const strategies = await availableStrategies();
    const available = strategies.some(
      (s) => s.qualifiedId === strategyQualifiedId,
    );
    const team = registered?.team;
    if (!registered || !team) {
      issues.push({
        path: "strategyQualifiedId",
        message: `"${strategyQualifiedId}" is not a channel that can serve teams. Pick one from notification.listTeamChannelStrategies.`,
      });
      return { ok: false, issues };
    }
    if (!available) {
      issues.push({
        path: "strategyQualifiedId",
        message: `${resolveText(registered.label)} is disabled or not configured. Ask a notification admin to enable it under Settings > Organization > Notification routing.`,
      });
    }
    // Fresh input at the current version: validate, never migrate.
    const parsed = team.address.safeValidate(address);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({
          path: ["address", ...issue.path.map(String)].join("."),
          message: issue.message,
        });
      }
      return { ok: false, issues };
    }
    for (const url of urlsIn(parsed.data)) {
      const verdict = await validateWebhookUrl({ url, lookupFn });
      if (!verdict.ok) {
        issues.push({ path: "address", message: `Blocked destination: ${verdict.error}` });
      }
    }
    if (issues.length > 0) return { ok: false, issues };
    const stored = { version: team.address.version, data: parsed.data };
    return {
      ok: true,
      draft: {
        strategy: registered,
        address: stored,
        destination: team.describe({ address: parsed.data }),
      },
    };
  };


  // ─── Read ────────────────────────────────────────────────────────────────

  /** The full, current-version address of a channel (decrypted, migrated). */
  const addressOf = async ({
    strategy,
    channelId,
  }: {
    strategy: RegisteredNotificationStrategy;
    channelId: string;
  }): Promise<unknown> => {
    const team = strategy.team;
    if (!team) throw new Error(`${strategy.qualifiedId} no longer serves teams`);
    const address = await configService.get({
      id: teamChannelAddressConfigId(channelId),
      config: team.address,
    });
    if (address === undefined) throw new Error("The channel has no stored address.");
    return address;
  };

  /** Store the full address and return the redacted copy the row keeps. */
  const storeAddress = async ({
    strategy,
    channelId,
    data,
  }: {
    strategy: RegisteredNotificationStrategy;
    channelId: string;
    data: unknown;
  }): Promise<{ version: number; data: unknown }> => {
    const team = strategy.team;
    if (!team) throw new Error(`${strategy.qualifiedId} no longer serves teams`);
    const id = teamChannelAddressConfigId(channelId);
    await configService.set({
      id,
      config: team.address,
      data: await team.address.parse({ version: team.address.version, data }),
      // Kept secrets are filled in already: one that is missing was removed.
      complete: true,
    });
    const redacted = await configService.getRedacted({ id, config: team.address });
    return { version: team.address.version, data: redacted ?? {} };
  };

  /** Fingerprint of a channel's current full address. */
  const fingerprintOf = async (row: { id: string; strategyQualifiedId: string }) => {
    const strategy = strategyRegistry.getStrategy({ qualifiedId: row.strategyQualifiedId });
    if (!strategy) return "";
    return addressFingerprint(await addressOf({ strategy, channelId: row.id }));
  };

  /**
   * Refuse an address that was just read when the channel was given another one
   * meanwhile. `update` withdraws the proof BEFORE it stores a new address, so
   * a proof that still stands belongs to the address read before this check.
   */
  const assertStillVerified = async (row: TeamChannelRow): Promise<void> => {
    const current = await loadChannel(row.id);
    if (current?.verifiedAt?.getTime() !== row.verifiedAt?.getTime()) {
      throw new Error("The address of this channel changed. Confirm the new address first.");
    }
  };

  /** One channel, or `null` when it is missing or the caller may not see it. */
  const getVisible = async ({ user, id }: { user: ContextUser; id: string }) => {
    const row = await loadChannel(id);
    if (!row) return null;
    const { canView } = await accessOf({ user, teamId: row.teamId });
     
    return canView ? { id: row.id, teamId: row.teamId, name: row.name } : null;
  };

  const list = async ({
    teamId,
    includeAddress = true,
  }: {
    teamId: string;
    /** Only for callers who may manage the channel (prefills an edit). */
    includeAddress?: boolean;
  }): Promise<TeamChannel[]> => {
    const rows = await database
      .select()
      .from(schema.notificationTeamChannels)
      .where(eq(schema.notificationTeamChannels.teamId, teamId))
      .orderBy(schema.notificationTeamChannels.createdAt);
    const strategies = await availableStrategies();
    const available = new Set(strategies.map((s) => s.qualifiedId));
    const pending =
      rows.length === 0
        ? []
        : await database
            .select({
              userId: schema.notificationDigestItems.userId,
              count: sql<number>`count(*)::int`,
            })
            .from(schema.notificationDigestItems)
            .where(
              and(
                inArray(
                  schema.notificationDigestItems.userId,
                  rows.map((row) => teamChannelRecipient(row.id)),
                ),
                isNull(schema.notificationDigestItems.deliveredAt),
              ),
            )
            .groupBy(schema.notificationDigestItems.userId);
    const pendingBy = new Map(pending.map((p) => [p.userId, p.count]));
    return Promise.all(
      rows.map(async (row) => {
        const strategy = strategyRegistry.getStrategy({ qualifiedId: row.strategyQualifiedId });
        let destination = "(unavailable)";
        let storedAddressSecretFields: string[] = [];
        let shownAddress = includeAddress ? redactedAddressOf({ row, strategy }) : {};
        if (strategy?.team) {
          try {
            const fullAddress = await addressOf({ strategy, channelId: row.id });
            if (includeAddress) {
              // Redacted now, by the current schema: the row's own copy is as
              // old as the last save.
              shownAddress = redactConfigSecrets({
                schema: strategy.team.address.schema,
                data: asAddress(fullAddress),
              });
              storedAddressSecretFields = storedSecretFieldsOf({
                schema: strategy.team.address.schema,
                data: asAddress(fullAddress),
              });
            }
            destination = strategy.team.describe({ address: fullAddress });
          } catch (error) {
            logger.warn(
              `[team-channels] Cannot describe channel ${row.id}: ${extractErrorMessage(error)}`,
            );
          }
        }
        return {
          id: row.id,
          teamId: row.teamId,
          strategyQualifiedId: row.strategyQualifiedId,
          strategyDisplayName: strategy ? resolveText(strategy.label) : unknownName({ thing: "channel" }),
          name: row.name,
          destination,
          enabled: row.enabled,
          verified: row.verifiedAt !== null,
          verifiedAt: row.verifiedAt ?? undefined,
          lastDeliveredAt: row.lastDeliveredAt ?? undefined,
          lastError: row.lastError ?? undefined,
          createdAt: row.createdAt,
          strategyAvailable: available.has(row.strategyQualifiedId),
          schedule: scheduleOfRow(row),
          pendingCount: pendingBy.get(teamChannelRecipient(row.id)) ?? 0,
          address: shownAddress,
          storedAddressSecretFields,
        };
      }),
    );
  };

  // ─── Codes ───────────────────────────────────────────────────────────────

  /** Fixed-window counter on the shared cache: 5 code sends per team per minute. */
  const takeSendSlot = async (
    teamId: string,
  ): Promise<{ allowed: true } | { allowed: false; retryAfterMs: number }> => {
    const key = `team-channel-sends:${teamId}`;
    const nowMs = now().getTime();
    const stored = await cacheScope.provider.get<{ count: number; windowStart: number }>({ key });
    const window =
      !stored || nowMs - stored.windowStart >= SEND_WINDOW_MS
        ? { count: 0, windowStart: nowMs }
        : stored;
    if (window.count >= TEAM_CHANNEL_SENDS_PER_MINUTE) {
      return {
        allowed: false,
        retryAfterMs: Math.max(1000, window.windowStart + SEND_WINDOW_MS - nowMs),
      };
    }
    await cacheScope.provider.set(
      { key, value: { count: window.count + 1, windowStart: window.windowStart }, ttlMs: Math.max(1000, window.windowStart + SEND_WINDOW_MS - nowMs) },
    );
    return { allowed: true };
  };

  /** Send one payload to a channel through its strategy (no follow logic). */
  const sendToChannel = async ({
    row,
    teamName,
    payload,
    proven,
  }: {
    row: typeof schema.notificationTeamChannels.$inferSelect;
    teamName: string;
    payload: NotificationPayload;
    /** Only to an address the team confirmed. Off for the code that proves it. */
    proven: boolean;
  }) => {
    const strategy = strategyRegistry.getStrategy({ qualifiedId: row.strategyQualifiedId });
    if (!strategy?.team) throw new Error("The channel's strategy no longer serves teams.");
    const meta = await strategyService.getStrategyMeta(strategy.qualifiedId);
    if (!meta.enabled) throw new Error(`${resolveText(strategy.label)} is disabled.`);
    const strategyConfig = await strategyService.getStrategyConfig({ strategy });
    if (strategyConfig === undefined) throw new Error(`${resolveText(strategy.label)} is not configured.`);
    const layoutConfig = await strategyService.getLayoutConfig({ strategy });
    const address = await addressOf({ strategy, channelId: row.id });
    if (proven) await assertStillVerified(row);
    const { contact, userConfig } = strategy.team.toRecipient({ address });
    const sendContext: ErasedNotificationSendContext = {
      // A team is not a user: the synthetic id never matches a real user.
      user: { userId: `team:${row.teamId}`, displayName: teamName },
      contact,
      notification: payload,
      strategyConfig,
      userConfig,
      layoutConfig,
      logger,
    };
    return strategy.send(sendContext);
  };

  /**
   * Issue a code for the caller and send it to the channel. The code confirms
   * only this channel at this address, and only for the person who asked.
   */
  const sendCode = async ({
    user,
    row,
    teamName,
  }: {
    user: ContextUser;
    row: typeof schema.notificationTeamChannels.$inferSelect;
    teamName: string;
  }): Promise<TeamChannelCodeResult> => {
    const caller = teamChannelCallerOf(user);
    if (caller.kind !== "user") {
      return { status: "failed", error: "Only a signed-in person can verify a team channel." };
    }
    const slot = await takeSendSlot(row.teamId);
    if (!slot.allowed) return { status: "rate-limited", retryAfterMs: slot.retryAfterMs };
    const requester =
      user && "name" in user && typeof user.name === "string" ? user.name : unknownName({ thing: "user" });
    const email = user && "email" in user && typeof user.email === "string" ? user.email : undefined;
    const issued = await verification.issue({
      userId: caller.userId,
      purpose: TEAM_CHANNEL_VERIFICATION_PURPOSE,
      subject: `team-channel:${row.id}`,
      requester: { name: requester, ...(email ? { email } : {}) },
      action: `send the alerts of the Checkstack team "${teamName}" here`,
      context: { team: teamName, channel: row.name, address: await fingerprintOf(row) },
    });
    if (!issued.ok) return { status: "rate-limited", retryAfterMs: issued.retryAfterMs };
    try {
      const result = await sendToChannel({
        proven: false,
        row,
        teamName,
        payload: {
          title: `Verify this channel for ${teamName}`,
          body: resolveText(issued.message),
          importance: "info",
          type: "notification.team-channel-verification",
        },
      });
      if (!result.ok) {
        return { status: "failed", error: extractErrorMessage(result.error ?? "Delivery failed") };
      }
    } catch (error) {
      return { status: "failed", error: extractErrorMessage(error) };
    }
    return { status: "sent", challengeId: issued.challengeId, expiresAt: issued.expiresAt };
  };

  const confirm = async ({
    user,
    row,
    challengeId,
    code,
  }: {
    user: ContextUser;
    row: typeof schema.notificationTeamChannels.$inferSelect;
    challengeId: string;
    code: string;
  }): Promise<ConfirmTeamChannelResult> => {
    const caller = teamChannelCallerOf(user);
    if (caller.kind !== "user") return { ok: false, reason: "not-yours" };
    const result = await verification.confirm({
      userId: caller.userId,
      purpose: TEAM_CHANNEL_VERIFICATION_PURPOSE,
      challengeId,
      code,
    });
    if (!result.ok) {
      return result.reason === "wrong"
        ? { ok: false, reason: "wrong", attemptsLeft: result.attemptsLeft }
        : { ok: false, reason: result.reason };
    }
    // The code proves THIS channel at the address it was sent to.
    if (
      result.subject !== `team-channel:${row.id}` ||
      result.context.address !== (await fingerprintOf(row))
    ) {
      return { ok: false, reason: "not-found" };
    }
    // Only while the channel is as it was read: an address that changed since is
    // not the one the code proves. Postgres keeps microseconds, a Date does not.
    const confirmed = await database
      .update(schema.notificationTeamChannels)
      .set({ verifiedAt: now(), updatedAt: now(), lastError: null })
      .where(
        and(
          eq(schema.notificationTeamChannels.id, row.id),
          sql`date_trunc('milliseconds', ${schema.notificationTeamChannels.updatedAt}) = ${sql.param(row.updatedAt, schema.notificationTeamChannels.updatedAt)}`,
        ),
      )
      .returning({ id: schema.notificationTeamChannels.id });
    return confirmed.length > 0 ? { ok: true } : { ok: false, reason: "not-found" };
  };

  // ─── Write ───────────────────────────────────────────────────────────────

  const create = async ({
    user,
    input,
  }: {
    user: ContextUser;
    input: { teamId: string; strategyQualifiedId: string; name: string; address: unknown };
  }): Promise<{ id: string; code: TeamChannelCodeResult }> => {
    const { teamName } = await authorize({ user, teamId: input.teamId });
    const validated = await validateDraft(input);
    if (!validated.ok) throw badRequest(validated.issues);
    const caller = teamChannelCallerOf(user);
    const [row] = await database
      .insert(schema.notificationTeamChannels)
      .values({
        teamId: input.teamId,
        strategyQualifiedId: validated.draft.strategy.qualifiedId,
        name: input.name.trim(),
        // The full address goes to the encrypted config store below.
        address: { version: validated.draft.address.version, data: {} },
        createdBy: caller.kind === "user" ? caller.userId : "service",
      })
      .returning();
    if (!row) throw new Error("Insert returned no row");
    const redacted = await storeAddress({
      strategy: validated.draft.strategy,
      channelId: row.id,
      data: validated.draft.address.data,
    });
    await database
      .update(schema.notificationTeamChannels)
      .set({ address: redacted })
      .where(eq(schema.notificationTeamChannels.id, row.id));
    const code = await sendCode({ user, row: { ...row, address: redacted }, teamName });
    return { id: row.id, code };
  };

  /**
   * An edited address with every secret the editor left blank filled from the
   * stored one (the editor only ever sees the redacted address). A secret sent
   * as `null` is removed, for an address that no longer needs it. The caller
   * must have authorized the channel.
   */
  const withKeptSecrets = async ({
    channelId,
    strategyQualifiedId,
    address,
  }: {
    channelId: string;
    strategyQualifiedId: string;
    address: Record<string, unknown>;
  }): Promise<Record<string, unknown>> => {
    const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyQualifiedId });
    if (!strategy?.team) return address;
    let current: Record<string, unknown> | undefined;
    try {
      current = asAddress(await addressOf({ strategy, channelId }));
    } catch {
      current = undefined;
    }
    const addressSchema = strategy.team.address.schema;
    // A `null` removes the secret, so it is not kept at the new address.
    await assertKeptSecretsStayWithDestination({
      schema: addressSchema,
      stored: current,
      incoming: Object.fromEntries(
        Object.entries(address).map(([key, value]) => [
          key,
          value === null ? SECRET_CLEAR_SENTINEL : value,
        ]),
      ),
      what: "channel address",
    });
    const merged = mergeConfigSecrets({ schema: addressSchema, incoming: address, stored: current });
    const nulls = Object.keys(address).filter((key) => address[key] === null);
    const removed = storedSecretFieldsOf({
      schema: addressSchema,
      data: Object.fromEntries(nulls.map((key) => [key, "removed"])),
    });
    for (const key of removed) delete merged[key];
    return merged;
  };

  /**
   * Whether a validated draft address is another one than the stored address.
   * Compared on the whole address, secrets included, because what is shown of
   * a webhook does not change with its URL.
   */
  const isNewAddress = async ({
    channel,
    address,
  }: {
    channel: { id: string; strategyQualifiedId: string };
    address: unknown;
  }): Promise<boolean> => {
    // An address that cannot be read counts as another one.
    const before = await fingerprintOf(channel).catch(() => "");
    return addressFingerprint(address) !== before;
  };

  /**
   * Rename, switch, reschedule or re-address a channel. A changed address is
   * unverified at once and gets a fresh code, exactly like a new channel: the
   * returned `code` drives the same "type the code" step.
   */
  const update = async ({
    user,
    input,
  }: {
    user: ContextUser;
    input: {
      id: string;
      name?: string;
      enabled?: boolean;
      address?: Record<string, unknown>;
      schedule?: TeamChannelSchedule;
    };
  }): Promise<{ code?: TeamChannelCodeResult }> => {
    const { row, teamName } = await authorizeChannel({ user, id: input.id });
    const patch: Partial<typeof schema.notificationTeamChannels.$inferInsert> = {
      updatedAt: now(),
    };
    if (input.name !== undefined) {
      const issues = nameIssues(input.name);
      if (issues.length > 0) throw badRequest(issues);
      patch.name = input.name.trim();
    }
    if (input.enabled !== undefined) patch.enabled = input.enabled;
    if (input.schedule !== undefined) Object.assign(patch, scheduleColumns(input.schedule));
    const savePatch = async () => {
      const [saved] = await database
        .update(schema.notificationTeamChannels)
        .set(patch)
        .where(eq(schema.notificationTeamChannels.id, row.id))
        .returning();
      return saved;
    };
    let addressChanged = false;
    if (input.address !== undefined) {
      const validated = await validateDraft({
        strategyQualifiedId: row.strategyQualifiedId,
        name: input.name ?? row.name,
        address: await withKeptSecrets({
          channelId: row.id,
          strategyQualifiedId: row.strategyQualifiedId,
          address: input.address,
        }),
      });
      if (!validated.ok) throw badRequest(validated.issues);
      addressChanged = await isNewAddress({ channel: row, address: validated.draft.address.data });
      if (addressChanged) {
        // A new address must be proven again before it receives anything, so the
        // proof goes first: whatever fails below leaves an unconfirmed channel.
        patch.verifiedAt = null;
        await savePatch();
      }
      patch.address = await storeAddress({
        strategy: validated.draft.strategy,
        channelId: row.id,
        data: validated.draft.address.data,
      });
    }
    const updated = await savePatch();
    if (!addressChanged || !updated) return {};
    return { code: await sendCode({ user, row: updated, teamName }) };
  };

  const remove = async ({ user, id }: { user: ContextUser; id: string }): Promise<void> => {
    const row = await loadChannel(id);
    if (!row) return;
    await authorize({ user, teamId: row.teamId });
    await database
      .delete(schema.notificationTeamChannels)
      .where(eq(schema.notificationTeamChannels.id, row.id));
    await configService.delete({ id: teamChannelAddressConfigId(row.id) });
  };

  /**
   * Boot step for addresses an older release stored in the clear: reading each
   * one encrypts it (see `healStoredConfigs`), and the row's own copy loses the
   * fields that are secret now. Safe on every pod and safe to repeat.
   */
  const healStoredAddresses = async ({
    advisoryLock,
  }: {
    advisoryLock: Pick<AdvisoryLockService, "tryAcquire">;
  }): Promise<void> => {
    const rows = await database.select().from(schema.notificationTeamChannels);
    const configs: Array<{ id: string; config: Versioned<unknown> }> = [];
    for (const row of rows) {
      const strategy = strategyRegistry.getStrategy({ qualifiedId: row.strategyQualifiedId });
      if (!strategy?.team) continue;
      configs.push({ id: teamChannelAddressConfigId(row.id), config: strategy.team.address });
      const copy = z.record(z.string(), z.unknown()).safeParse(row.address.data);
      const inClear = storedSecretFieldsOf({
        schema: strategy.team.address.schema,
        data: copy.data,
      });
      if (inClear.length === 0) continue;
      await database
        .update(schema.notificationTeamChannels)
        .set({ address: { ...row.address, data: redactedAddressOf({ row, strategy }) } })
        // Only the copy that was read: a save in between wrote a clean one.
        .where(
          and(
            eq(schema.notificationTeamChannels.id, row.id),
            eq(schema.notificationTeamChannels.address, row.address),
          ),
        );
    }
    await healStoredConfigs({
      owner: "notification-team-channels",
      configService,
      configs,
      advisoryLock,
      logger,
    });
  };

  /** Drop every channel and follow of teams that no longer exist. */
  const removeDeletedTeams = async ({ teamIds }: { teamIds: string[] }): Promise<void> => {
    for (const teamId of teamIds) {
      const { teamExists } = await authClient.isManagerOfTeam({ userId: "service", teamId });
      if (teamExists) continue;
      const removed = await database
        .delete(schema.notificationTeamChannels)
        .where(eq(schema.notificationTeamChannels.teamId, teamId))
        .returning({ id: schema.notificationTeamChannels.id });
      for (const { id } of removed) {
        await configService.delete({ id: teamChannelAddressConfigId(id) });
      }
      await database
        .delete(schema.notificationTeamFollows)
        .where(eq(schema.notificationTeamFollows.teamId, teamId));
    }
  };

  const prune = async ({ before }: { before: Date }): Promise<void> => {
    await database
      .delete(schema.notificationTeamDeliveries)
      .where(lt(schema.notificationTeamDeliveries.attemptedAt, before));
    await database
      .delete(schema.notificationTeamThreadMessages)
      .where(lt(schema.notificationTeamThreadMessages.updatedAt, before));
  };

  // ─── Delivery ────────────────────────────────────────────────────────────

  /**
   * Which teams receive a notification: team follows (the same decision as
   * people), then the TEAM read check (fail closed), then the alert type's
   * rule gate (a current manager holds every rule).
   */
  const resolveTeams = async ({
    alertTypeId,
    readRuleIds,
    about,
    importance,
    environmentId,
  }: {
    alertTypeId: string;
    readRuleIds: readonly string[];
    about: readonly FollowSubject[];
    importance: FollowImportance;
    environmentId: string | null;
  }): Promise<string[]> => {
    const { recipients, graph } = await resolveTeamFollowRecipients({
      db: database,
      alertTypeId,
      about,
      importance,
      environmentId,
    });
    if (recipients.size === 0) return [];
    const readable = await filterTeamRecipientsByReadAccess({
      recipients,
      graph,
      resolverFor: getResourceAccessResolver,
      onError: onReadCheckError,
    });
    return filterByAlertTypeRules({
      ids: readable,
      readRuleIds,
      holdersOf: async ({ ids, ruleId }) => {
        const vouched = await authClient.filterTeamsVouchedByManagers({
          teamIds: ids,
          accessRule: ruleId,
        });
        return vouched.teamIds;
      },
      onError: onReadCheckError,
    });
  };

  /**
   * Acknowledge button handles for the channels that render buttons: one per
   * channel, minted for the channel (`team-channel:<id>`), not a person. A
   * click acts as the clicker's linked Checkstack user.
   */
  const createAckHandles = async ({
    channels,
    acknowledge,
  }: {
    channels: readonly TeamChannelRow[];
    acknowledge: FanOutAcknowledge;
  }): Promise<{ handles: Map<string, string>; label?: string }> => {
    const handles = new Map<string, string>();
    const action = acknowledgeActions.get(acknowledge.actionId);
    const params = action
      ? prepareAckParams({ action, params: acknowledge.params })
      : undefined;
    if (!action || !params?.ok) {
      logger.warn(
        `[team-channels] Ignoring acknowledge button: ${action ? "invalid params" : `unknown action ${acknowledge.actionId}`}`,
      );
      return { handles };
    }
    const expiresAt = new Date(now().getTime() + INTERACTION_ACTION_TTL_MS);
    const byStrategy = new Map<string, TeamChannelRow[]>();
    for (const row of channels) {
      const list = byStrategy.get(row.strategyQualifiedId) ?? [];
      list.push(row);
      byStrategy.set(row.strategyQualifiedId, list);
    }
    for (const [strategyQualifiedId, rows] of byStrategy) {
      const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyQualifiedId });
      if (!strategy?.interactions) continue;
      try {
        const strategyConfig = await strategyService.getStrategyConfig({ strategy });
        if (strategyConfig === undefined || !strategy.interactions.isEnabled({ strategyConfig })) {
          continue;
        }
        const created = await interactions.createActions({
          actionId: acknowledge.actionId,
          params: params.params,
          paramsVersion: params.paramsVersion,
          strategyQualifiedId,
          recipients: rows.map((row) => ({
            userId: teamChannelRecipient(row.id),
            notificationId: null,
          })),
          expiresAt,
        });
        for (const row of rows) {
          const handle = created.get(teamChannelRecipient(row.id));
          if (handle) handles.set(row.id, handle);
        }
      } catch (error) {
        logger.error(
          `[team-channels] Could not create acknowledge handles for ${strategyQualifiedId}: ${extractErrorMessage(error)}`,
        );
      }
    }
    return {
      handles,
      label: action.label === undefined ? undefined : resolveText(action.label),
    };
  };

  /**
   * Deliver one followed notification to every verified, enabled channel of
   * the teams that may receive it. Each channel follows its own schedule: sent
   * now, or held for its digest (hourly / daily) or until its quiet hours end.
   * One message per channel; replies in the channel's thread when the
   * notification is threaded; an Acknowledge button when the caller attached
   * one and the channel renders buttons. With an idempotency key a retried
   * dispatch sends (or holds) nothing twice: the delivery row is claimed first.
   * `failedChannels` counts the channels that could not be tried; the caller
   * dispatches again with the same key.
   */
  const dispatch = async ({
    alertTypeId,
    readRuleIds,
    about,
    importance,
    environmentId,
    idempotencyKey,
    payload,
    details,
    thread,
    acknowledge,
    raisedAt,
    resumed = false,
  }: {
    alertTypeId: string;
    readRuleIds: readonly string[];
    about: readonly FollowSubject[];
    importance: FollowImportance;
    environmentId: string | null;
    idempotencyKey: string | undefined;
    /** The externally-qualified payload (absolute links). */
    payload: NotificationPayload;
    /** Times, written into the body in each channel's time zone. */
    details?: NotificationDetails;
    thread?: { key: string; event: "start" | "update" | "resolve" };
    acknowledge?: FanOutAcknowledge;
    /**
     * When the alert was raised. Every run of one alert passes the same time:
     * it decides which message of a thread is the newer one.
     */
    raisedAt: Date;
    /** This dispatch finishes one that was interrupted. */
    resumed?: boolean;
  }): Promise<{ deliveredChannels: number; failedChannels: number }> => {
    const teamIds = await resolveTeams({
      alertTypeId,
      readRuleIds,
      about,
      importance,
      environmentId,
    });
    if (teamIds.length === 0) return { deliveredChannels: 0, failedChannels: 0 };
    const channels = await database
      .select()
      .from(schema.notificationTeamChannels)
      .where(
        and(
          inArray(schema.notificationTeamChannels.teamId, teamIds),
          eq(schema.notificationTeamChannels.enabled, true),
          isNotNull(schema.notificationTeamChannels.verifiedAt),
        ),
      );
    const ack =
      acknowledge && thread?.event !== "resolve" && channels.length > 0
        ? await createAckHandles({ channels, acknowledge })
        : undefined;
    let delivered = 0;
    let failed = 0;
    const deliverTo = async (row: TeamChannelRow): Promise<void> => {
      const handle = ack?.handles.get(row.id);
      const local: NotificationPayload = {
        ...payload,
        body: bodyWithTimes({ body: payload.body, details, timeZone: row.timeZone, now: now() }),
      };
      const withButton: NotificationPayload = handle
        ? {
            ...local,
            interactive: {
              acknowledge: { actionId: handle, ...(ack?.label ? { label: ack.label } : {}) },
            },
          }
        : local;
      try {
        if (
          await deliverOne({
            row,
            alertTypeId,
            idempotencyKey,
            payload: withButton,
            thread,
            raisedAt,
            resumed,
          })
        ) {
          delivered += 1;
        }
      } catch (error) {
        failed += 1;
        logger.error(
          `[team-channels] Delivery to channel ${row.id} failed: ${extractErrorMessage(error)}`,
        );
      }
    };
    await mapWithConcurrency({
      items: channels,
      limit: CHANNEL_CONCURRENCY,
      fn: deliverTo,
    });
    return { deliveredChannels: delivered, failedChannels: failed };
  };

  const deliverOne = async ({
    row,
    alertTypeId,
    idempotencyKey,
    payload,
    thread,
    raisedAt,
    resumed,
  }: {
    row: TeamChannelRow;
    alertTypeId: string;
    idempotencyKey: string | undefined;
    payload: NotificationPayload;
    thread?: { key: string; event: "start" | "update" | "resolve" };
    raisedAt: Date;
    resumed: boolean;
  }): Promise<boolean> => {
    const deliveries = schema.notificationTeamDeliveries;
    if (
      resumed &&
      thread &&
      (await hasNewerDelivery({
        channelId: row.id,
        threadKey: thread.key,
        after: raisedAt,
        exceptKey: idempotencyKey,
      }))
    ) {
      // "Down" must not arrive after "recovered".
      return false;
    }
    // Claim first: a retried dispatch with the same key finds the row and
    // stops, unless whoever claimed it is long gone without an outcome.
    const [fresh] = await database
      .insert(deliveries)
      .values({
        teamChannelId: row.id,
        idempotencyKey: idempotencyKey ?? null,
        alertTypeId,
        title: payload.title.slice(0, 500),
        status: "failure",
        errorMessage: PENDING_DELIVERY,
        threadKey: thread?.key ?? null,
        attemptedAt: now(),
        createdAt: raisedAt,
      })
      .onConflictDoNothing()
      .returning({ id: deliveries.id });
    const [claim] =
      fresh || idempotencyKey === undefined
        ? [fresh]
        : await database
            .update(deliveries)
            .set({ attemptedAt: now() })
            .where(
              and(
                eq(deliveries.teamChannelId, row.id),
                eq(deliveries.idempotencyKey, idempotencyKey),
                eq(deliveries.status, "failure"),
                eq(deliveries.errorMessage, PENDING_DELIVERY),
                lt(
                  deliveries.attemptedAt,
                  new Date(now().getTime() - PENDING_DELIVERY_LEASE_MS),
                ),
              ),
            )
            .returning({ id: deliveries.id });
    if (!claim) {
      // Another run may have stopped in the middle of this very send. Until its
      // claim runs out nobody can tell, so the caller has to come back.
      if (await isUnsettled({ channelId: row.id, idempotencyKey })) {
        throw new Error("an earlier send has no outcome yet");
      }
      return false;
    }
    let prepared: Awaited<ReturnType<typeof prepareSend>>;
    try {
      prepared = await prepareSend({ row, claimId: claim.id, payload, thread });
    } catch (error) {
      // Nothing was sent: free the claim for the next dispatch. A claim that is
      // settled stays: the message was held, only the answer got lost.
      await database
        .delete(deliveries)
        .where(
          and(
            eq(deliveries.id, claim.id),
            eq(deliveries.status, "failure"),
            eq(deliveries.errorMessage, PENDING_DELIVERY),
          ),
        );
      throw error;
    }
    if (!prepared) return false;
    try {
      return await sendAndSettle({ row, ...prepared });
    } catch (error) {
      // It was sent; only its outcome could not be stored. Never send it twice.
      logger.error(
        `[team-channels] Could not store the outcome for channel ${row.id}: ${extractErrorMessage(error)}`,
      );
      return false;
    }
  };

  /** Whether the delivery with this key was claimed and has no outcome. */
  const isUnsettled = async ({
    channelId,
    idempotencyKey,
  }: {
    channelId: string;
    idempotencyKey: string | undefined;
  }): Promise<boolean> => {
    if (idempotencyKey === undefined) return false;
    const deliveries = schema.notificationTeamDeliveries;
    const [open] = await database
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.teamChannelId, channelId),
          eq(deliveries.idempotencyKey, idempotencyKey),
          eq(deliveries.status, "failure"),
          eq(deliveries.errorMessage, PENDING_DELIVERY),
        ),
      )
      .limit(1);
    return open !== undefined;
  };

  /**
   * Whether the channel got another message of the thread raised after `after`.
   * The delivery with the key `exceptKey` is the asking alert's own.
   */
  const hasNewerDelivery = async ({
    channelId,
    threadKey,
    after,
    exceptKey,
  }: {
    channelId: string;
    threadKey: string;
    after: Date;
    exceptKey?: string;
  }): Promise<boolean> => {
    const deliveries = schema.notificationTeamDeliveries;
    const [newer] = await database
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.teamChannelId, channelId),
          eq(deliveries.threadKey, threadKey),
          gt(deliveries.createdAt, after),
          exceptKey === undefined
            ? undefined
            : or(isNull(deliveries.idempotencyKey), ne(deliveries.idempotencyKey, exceptKey)),
        ),
      )
      .limit(1);
    return newer !== undefined;
  };

  /**
   * What to send for a claimed delivery, or `undefined` when the message was
   * held for the channel's digest or quiet hours.
   */
  const prepareSend = async ({
    row,
    claimId,
    payload,
    thread,
  }: {
    row: TeamChannelRow;
    claimId: string;
    payload: NotificationPayload;
    thread?: { key: string; event: "start" | "update" | "resolve" };
  }): Promise<
    | { hadRoot: boolean; retry: Extract<DeliveryRetry, { kind: "team-channel" }> }
    | undefined
  > => {
    // Quiet hours / digest: hold instead of sending, like a person's channel.
    const decision = decideDelivery({
      now: now(),
      importance: payload.importance,
      urgency: "normal",
      ...deliverySettingsOfRow(row),
    });
    if (decision.kind === "hold") {
      // Digests carry no buttons: the held copy is the plain notification.
      const { interactive: _button, thread: _thread, ...held } = payload;
      // Held and settled together: an interruption leaves neither, so the next
      // run holds the message, and holds it once.
      await database.transaction(async (tx) => {
        await digests.insert({
          tx,
          item: {
            userId: teamChannelRecipient(row.id),
            strategyQualifiedId: row.strategyQualifiedId,
            notificationId: null,
            payload: { ...held },
            importance: payload.importance,
            heldBy: decision.heldBy,
            releaseAt: decision.releaseAt,
          },
        });
        await tx
          .update(schema.notificationTeamDeliveries)
          .set({ status: "success", errorMessage: null, attemptedAt: now() })
          .where(eq(schema.notificationTeamDeliveries.id, claimId));
      });
      return undefined;
    }

    const [root] = thread
      ? await database
          .select()
          .from(schema.notificationTeamThreadMessages)
          .where(
            and(
              eq(schema.notificationTeamThreadMessages.threadKey, thread.key),
              eq(schema.notificationTeamThreadMessages.teamChannelId, row.id),
            ),
          )
          .limit(1)
      : [];
    const sent: NotificationPayload = {
      ...payload,
      ...(thread
        ? {
            thread: {
              event: root ? (thread.event === "start" ? "update" : thread.event) : "start",
              // Channels that update one entry in place (Backstage `scope`)
              // key it by the thread, the same for every message.
              key: thread.key,
              ...(root
                ? {
                    root: {
                      externalId: root.externalId,
                      ...(root.externalMeta ? { meta: root.externalMeta } : {}),
                    },
                  }
                : {}),
            },
          }
        : {}),
    };
    return {
      hadRoot: root !== undefined,
      retry: {
        kind: "team-channel",
        channelId: row.id,
        deliveryId: claimId,
        payload: sent,
        sent: 1,
        ...(root ? { rootUpdatedAt: root.updatedAt.toISOString() } : {}),
        ...(thread ? { threadKey: thread.key } : {}),
      },
    };
  };

  /**
   * One send of a claimed team delivery: queue the next send of a retryable
   * failure, then store the outcome and the thread root. Returns whether it arrived.
   */
  const sendAndSettle = async ({
    row,
    hadRoot,
    retry,
  }: {
    row: typeof schema.notificationTeamChannels.$inferSelect;
    hadRoot: boolean;
    /** This send, as a retry would repeat it. */
    retry: Extract<DeliveryRetry, { kind: "team-channel" }>;
  }): Promise<boolean> => {
    const { threadKey } = retry;
    let result: NotificationDeliveryResult;
    try {
      result = await sendToChannel({
        row,
        teamName: row.name,
        payload: retry.payload,
        proven: true,
      });
    } catch (error) {
      result = { ok: false, error: extractErrorMessage(error) };
    }
    // Queued before the outcome is stored: an interrupted alert that is resumed
    // leaves a delivery with an outcome alone.
    const plan = planRetry({ result, sent: retry.sent });
    if (plan && enqueueRetry) {
      await enqueueRetry({
        data: { ...retry, sent: retry.sent + 1 },
        delaySeconds: plan.delaySeconds,
      });
    }
    const errorMessage = result.ok
      ? undefined
      : extractErrorMessage(result.error ?? "Delivery failed");
    const { threadRoot } = result;
    const at = now();
    await database
      .update(schema.notificationTeamDeliveries)
      .set({
        status: errorMessage === undefined ? "success" : "failure",
        errorMessage: errorMessage ?? null,
        attemptedAt: at,
      })
      .where(eq(schema.notificationTeamDeliveries.id, retry.deliveryId));
    await database
      .update(schema.notificationTeamChannels)
      .set(
        errorMessage === undefined
          ? { lastDeliveredAt: at, lastError: null }
          : { lastError: errorMessage.slice(0, 1000) },
      )
      .where(eq(schema.notificationTeamChannels.id, row.id));
    if (threadKey !== undefined && errorMessage === undefined) {
      if (threadRoot) {
        await database
          .insert(schema.notificationTeamThreadMessages)
          .values({
            threadKey,
            teamChannelId: row.id,
            externalId: threadRoot.externalId,
            externalMeta: threadRoot.meta ?? null,
          })
          .onConflictDoUpdate({
            target: [
              schema.notificationTeamThreadMessages.threadKey,
              schema.notificationTeamThreadMessages.teamChannelId,
            ],
            set: {
              externalId: threadRoot.externalId,
              externalMeta: threadRoot.meta ?? null,
              updatedAt: sql`now()`,
            },
          });
      } else if (hadRoot) {
        await database
          .update(schema.notificationTeamThreadMessages)
          .set({ updatedAt: at })
          .where(
            and(
              eq(schema.notificationTeamThreadMessages.threadKey, threadKey),
              eq(schema.notificationTeamThreadMessages.teamChannelId, row.id),
            ),
          );
      }
    }
    return errorMessage === undefined;
  };

  /** Send a failed team delivery again, unless the channel or thread moved on. */
  const retryDelivery = async ({
    data,
  }: {
    data: Extract<DeliveryRetry, { kind: "team-channel" }>;
  }): Promise<void> => {
    const row = await loadChannel(data.channelId);
    if (!row || !row.enabled || row.verifiedAt === null) return;
    const [root] =
      data.threadKey === undefined
        ? []
        : await database
            .select()
            .from(schema.notificationTeamThreadMessages)
            .where(
              and(
                eq(schema.notificationTeamThreadMessages.threadKey, data.threadKey),
                eq(schema.notificationTeamThreadMessages.teamChannelId, row.id),
              ),
            )
            .limit(1);
    // A later message of the thread arrived meanwhile: "down" must not follow
    // "recovered".
    if (root && root.updatedAt.toISOString() !== data.rootUpdatedAt) return;
    // Not every channel reports a thread root, so the deliveries decide too: a
    // newer one of the thread, sent or still being tried, replaces this one.
    if (data.threadKey !== undefined) {
      const [own] = await database
        .select({ createdAt: schema.notificationTeamDeliveries.createdAt })
        .from(schema.notificationTeamDeliveries)
        .where(eq(schema.notificationTeamDeliveries.id, data.deliveryId))
        .limit(1);
      if (
        own &&
        (await hasNewerDelivery({
          channelId: row.id,
          threadKey: data.threadKey,
          after: own.createdAt,
        }))
      ) {
        return;
      }
    }
    await sendAndSettle({ row, hadRoot: root !== undefined, retry: data });
  };

  /**
   * Deliver ONE digest of a team channel: every claimed held item, as one
   * message. Resolves the channel from scratch (it may have been removed,
   * turned off or re-addressed while the items were held).
   */
  const deliverDigest = async ({
    channelId,
    items,
  }: {
    channelId: string;
    items: HeldItem[];
  }): Promise<DigestDeliveryOutcome> => {
    const row = await loadChannel(channelId);
    if (!row) return { outcome: "dropped", reason: "team channel removed" };
    if (!row.enabled || row.verifiedAt === null) {
      return { outcome: "dropped", reason: "team channel off or unverified" };
    }
    const strategy = strategyRegistry.getStrategy({ qualifiedId: row.strategyQualifiedId });
    if (!strategy?.team) return { outcome: "dropped", reason: "channel no longer serves teams" };
    const meta = await strategyService.getStrategyMeta(strategy.qualifiedId);
    if (!meta.enabled) return { outcome: "dropped", reason: "channel disabled" };
    const strategyConfig = await strategyService.getStrategyConfig({ strategy });
    if (strategyConfig === undefined) {
      return { outcome: "dropped", reason: "channel not configured" };
    }
    const digest = buildDigest({ items, now: now() });
    if (digest.items.length === 0) {
      return { outcome: "dropped", reason: "no readable held notification" };
    }
    const layoutConfig = await strategyService.getLayoutConfig({ strategy });
    let result: NotificationDeliveryResult;
    try {
      const address = await addressOf({ strategy, channelId: row.id });
      await assertStillVerified(row);
      const { contact, userConfig } = strategy.team.toRecipient({ address });
      const user = { userId: `team:${row.teamId}`, displayName: row.name };
      result = strategy.sendDigest
        ? await strategy.sendDigest({
            user,
            contact,
            digest,
            strategyConfig,
            userConfig,
            layoutConfig,
            logger,
          })
        : await strategy.send({
            user,
            contact,
            notification: buildDigestPlainPayload({ digest, now: now() }),
            strategyConfig,
            userConfig,
            layoutConfig,
            logger,
          });
    } catch (error) {
      result = { ok: false, error: extractErrorMessage(error) };
    }
    const errorMessage = result.ok
      ? undefined
      : extractErrorMessage(result.error ?? "Delivery failed");
    await database
      .update(schema.notificationTeamChannels)
      .set(
        errorMessage === undefined
          ? { lastDeliveredAt: now(), lastError: null }
          : { lastError: errorMessage.slice(0, 1000) },
      )
      .where(eq(schema.notificationTeamChannels.id, row.id));
    return errorMessage === undefined
      ? { outcome: "delivered" }
      : {
          outcome: "failed",
          error: errorMessage,
          failure: result.failure,
          retryAfterMs: result.retryAfterMs,
        };
  };

  return {
    authorize,
    authorizeView,
    accessOf,
    getVisible,
    authorizeChannel,
    canManage,
    deliverDigest,
    retryDelivery,
    withKeptSecrets,
    isNewAddress,
    listStrategies,
    search,
    validateDraft,
    list,
    create,
    update,
    remove,
    sendCode,
    confirm,
    resolveTeams,
    dispatch,
    removeDeletedTeams,
    healStoredAddresses,
    prune,
  };
}

export type TeamChannelService = ReturnType<typeof createTeamChannelService>;
