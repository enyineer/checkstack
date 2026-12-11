import { createHash } from "node:crypto";
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import {
  toJsonSchema,
  type ConfigService,
  type ErasedNotificationSendContext,
  type Logger,
  type NotificationPayload,
  type NotificationStrategyRegistry,
  type RegisteredNotificationStrategy,
  type SafeDatabase,
  type VerificationService,
} from "@checkstack/backend-api";
import {
  extractErrorMessage,
  resolveOptionalText,
  resolveText,
  type InferClient,
} from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import type { CachedScope } from "@checkstack/cache-utils";
import {
  TEAM_CHANNEL_SENDS_PER_MINUTE,
  TEAM_CHANNEL_VERIFICATION_PURPOSE,
  type ConfirmTeamChannelResult,
  type FollowImportance,
  type FollowSubject,
  type TeamChannel,
  type TeamChannelCodeResult,
  type TeamChannelStrategy,
  type TeamDestinationOption,
} from "@checkstack/notification-common";
import * as schema from "./schema";
import type { StrategyService } from "./strategy-service";
import type { NotificationResourceAccessResolver } from "./resource-access";
import {
  filterByAlertTypeRules,
  filterTeamRecipientsByReadAccess,
  resolveTeamFollowRecipients,
} from "./follow-engine";
import { canManageTeamChannels, teamChannelCallerOf } from "./team-channel-access";
import { validateWebhookUrl } from "./egress";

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
  /** DNS lookup for the egress check (tests). */
  lookupFn?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  now?: () => Date;
}) {
  const onReadCheckError = (error: unknown) => logReadCheckError({ logger, error });

  // ─── Authorization ───────────────────────────────────────────────────────

  /** Throw unless the caller may manage the team; returns the team's name. */
  const authorize = async ({
    user,
    teamId,
  }: {
    user: ContextUser;
    teamId: string;
  }): Promise<{ teamName: string }> => {
    const caller = teamChannelCallerOf(user);
    const lookup =
      caller.kind === "user"
        ? await authClient.isManagerOfTeam({ userId: caller.userId, teamId })
        : caller.kind === "service"
          ? await authClient.isManagerOfTeam({ userId: "service", teamId })
          : { isManager: false, teamExists: false, teamName: undefined };
    const verdict = canManageTeamChannels({
      caller,
      isManager: lookup.isManager,
      teamExists: lookup.teamExists,
    });
    if (verdict === "forbidden") {
      throw new ORPCError("FORBIDDEN", {
        message: "Only a manager of this team or a notification admin can manage its channels.",
      });
    }
    if (verdict === "team-not-found") {
      throw new ORPCError("NOT_FOUND", { message: `Team ${teamId} not found` });
    }
    return { teamName: lookup.teamName ?? teamId };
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
    if (!row) throw new ORPCError("NOT_FOUND", { message: `Team channel ${id} not found` });
    const { teamName } = await authorize({ user, teamId: row.teamId });
    return { row, teamName };
  };

  // ─── Strategies and drafts ───────────────────────────────────────────────

  /** Registered strategies that serve teams, enabled and configured by an admin. */
  const availableStrategies = async (): Promise<RegisteredNotificationStrategy[]> => {
    const out: RegisteredNotificationStrategy[] = [];
    for (const strategy of strategyRegistry.getStrategies()) {
      if (!strategy.team) continue;
      const meta = await strategyService.getStrategyMeta(strategy.qualifiedId);
      if (!meta.enabled) continue;
      const config = await strategyService.getStrategyConfig({ strategy });
      if (config === undefined) continue;
      out.push(strategy);
    }
    return out;
  };

  const listStrategies = async (): Promise<TeamChannelStrategy[]> => {
    const strategies = await availableStrategies();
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
          instructions: team.instructions,
          supportsSearch: team.list !== undefined,
        },
      ];
    });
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
    if (!strategy || !list) return [];
    const strategyConfig = await strategyService.getStrategyConfig({ strategy });
    const options = await list({ strategyConfig, query, logger });
    return options.flatMap((option) => {
      const address = z.record(z.string(), z.unknown()).safeParse(option.address);
      return address.success
        ? [{ address: address.data, label: option.label, description: option.description }]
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
    const issues: TeamChannelIssue[] = [];
    if (name.trim().length === 0) {
      issues.push({ path: "name", message: "Give the channel a name, e.g. #payments-alerts." });
    }
    const registered = strategyRegistry.getStrategy(strategyQualifiedId);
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
        message: `${resolveText(registered.label)} is disabled or not configured. Ask a notification admin to enable it under Settings > Notifications.`,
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
    await configService.set({ id, config: team.address, data: await team.address.parse({ version: team.address.version, data }) });
    const redacted = await configService.getRedacted({ id, config: team.address });
    return { version: team.address.version, data: redacted ?? {} };
  };

  /** Fingerprint of a channel's current full address. */
  const fingerprintOf = async (row: { id: string; strategyQualifiedId: string }) => {
    const strategy = strategyRegistry.getStrategy(row.strategyQualifiedId);
    if (!strategy) return "";
    return addressFingerprint(await addressOf({ strategy, channelId: row.id }));
  };

  const list = async ({ teamId }: { teamId: string }): Promise<TeamChannel[]> => {
    const rows = await database
      .select()
      .from(schema.notificationTeamChannels)
      .where(eq(schema.notificationTeamChannels.teamId, teamId))
      .orderBy(schema.notificationTeamChannels.createdAt);
    const strategies = await availableStrategies();
    const available = new Set(strategies.map((s) => s.qualifiedId));
    return Promise.all(
      rows.map(async (row) => {
        const strategy = strategyRegistry.getStrategy(row.strategyQualifiedId);
        let destination = "(unavailable)";
        if (strategy?.team) {
          try {
            destination = strategy.team.describe({
              address: await addressOf({ strategy, channelId: row.id }),
            });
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
          strategyDisplayName: strategy ? resolveText(strategy.label) : row.strategyQualifiedId,
          name: row.name,
          destination,
          enabled: row.enabled,
          verified: row.verifiedAt !== null,
          verifiedAt: row.verifiedAt ?? undefined,
          lastDeliveredAt: row.lastDeliveredAt ?? undefined,
          lastError: row.lastError ?? undefined,
          createdAt: row.createdAt,
          strategyAvailable: available.has(row.strategyQualifiedId),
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
    const stored = await cacheScope.provider.get<{ count: number; windowStart: number }>(key);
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
      key,
      { count: window.count + 1, windowStart: window.windowStart },
      Math.max(1000, window.windowStart + SEND_WINDOW_MS - nowMs),
    );
    return { allowed: true };
  };

  /** Send one payload to a channel through its strategy (no follow logic). */
  const sendToChannel = async ({
    row,
    teamName,
    payload,
  }: {
    row: typeof schema.notificationTeamChannels.$inferSelect;
    teamName: string;
    payload: NotificationPayload;
  }) => {
    const strategy = strategyRegistry.getStrategy(row.strategyQualifiedId);
    if (!strategy?.team) throw new Error("The channel's strategy no longer serves teams.");
    const meta = await strategyService.getStrategyMeta(strategy.qualifiedId);
    if (!meta.enabled) throw new Error(`${resolveText(strategy.label)} is disabled.`);
    const strategyConfig = await strategyService.getStrategyConfig({ strategy });
    if (strategyConfig === undefined) throw new Error(`${resolveText(strategy.label)} is not configured.`);
    const layoutConfig = await strategyService.getLayoutConfig({ strategy });
    const address = await addressOf({ strategy, channelId: row.id });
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
      user && "name" in user && typeof user.name === "string" ? user.name : caller.userId;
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
        row,
        teamName,
        payload: {
          title: `Verify this channel for ${teamName}`,
          body: issued.message,
          importance: "info",
          type: "notification.team-channel-verification",
        },
      });
      if (!result.success) {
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
    await database
      .update(schema.notificationTeamChannels)
      .set({ verifiedAt: now(), updatedAt: now(), lastError: null })
      .where(eq(schema.notificationTeamChannels.id, row.id));
    return { ok: true };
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

  const update = async ({
    user,
    input,
  }: {
    user: ContextUser;
    input: { id: string; name?: string; enabled?: boolean; address?: unknown };
  }): Promise<void> => {
    const { row } = await authorizeChannel({ user, id: input.id });
    const patch: Partial<typeof schema.notificationTeamChannels.$inferInsert> = {
      updatedAt: now(),
    };
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.enabled !== undefined) patch.enabled = input.enabled;
    if (input.address !== undefined) {
      const validated = await validateDraft({
        strategyQualifiedId: row.strategyQualifiedId,
        name: input.name ?? row.name,
        address: input.address,
      });
      if (!validated.ok) throw badRequest(validated.issues);
      const before = await fingerprintOf(row);
      patch.address = await storeAddress({
        strategy: validated.draft.strategy,
        channelId: row.id,
        data: validated.draft.address.data,
      });
      // A new address must be proven again before it receives anything.
      if ((await fingerprintOf(row)) !== before) patch.verifiedAt = null;
    }
    await database
      .update(schema.notificationTeamChannels)
      .set(patch)
      .where(eq(schema.notificationTeamChannels.id, row.id));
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
   * Deliver one followed notification to every verified, enabled channel of
   * the teams that may receive it. Instant (teams have no quiet hours or
   * digests); one message per channel; replies in the channel's thread when
   * the notification is threaded. With an idempotency key a retried dispatch
   * sends nothing twice: the delivery row is claimed before sending.
   */
  const dispatch = async ({
    alertTypeId,
    readRuleIds,
    about,
    importance,
    environmentId,
    idempotencyKey,
    payload,
    thread,
  }: {
    alertTypeId: string;
    readRuleIds: readonly string[];
    about: readonly FollowSubject[];
    importance: FollowImportance;
    environmentId: string | null;
    idempotencyKey: string | undefined;
    /** The externally-qualified payload (absolute links). */
    payload: NotificationPayload;
    thread?: { key: string; event: "start" | "update" | "resolve" };
  }): Promise<{ deliveredChannels: number }> => {
    const teamIds = await resolveTeams({
      alertTypeId,
      readRuleIds,
      about,
      importance,
      environmentId,
    });
    if (teamIds.length === 0) return { deliveredChannels: 0 };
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
    let delivered = 0;
    for (const row of channels) {
      try {
        if (await deliverOne({ row, alertTypeId, idempotencyKey, payload, thread })) {
          delivered += 1;
        }
      } catch (error) {
        logger.error(
          `[team-channels] Delivery to channel ${row.id} failed: ${extractErrorMessage(error)}`,
        );
      }
    }
    return { deliveredChannels: delivered };
  };

  const deliverOne = async ({
    row,
    alertTypeId,
    idempotencyKey,
    payload,
    thread,
  }: {
    row: typeof schema.notificationTeamChannels.$inferSelect;
    alertTypeId: string;
    idempotencyKey: string | undefined;
    payload: NotificationPayload;
    thread?: { key: string; event: "start" | "update" | "resolve" };
  }): Promise<boolean> => {
    // Claim first: a retried dispatch with the same key finds the row and stops.
    const [claim] = await database
      .insert(schema.notificationTeamDeliveries)
      .values({
        teamChannelId: row.id,
        idempotencyKey: idempotencyKey ?? null,
        alertTypeId,
        title: payload.title.slice(0, 500),
        status: "failure",
        errorMessage: "pending",
      })
      .onConflictDoNothing()
      .returning({ id: schema.notificationTeamDeliveries.id });
    if (!claim) return false;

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
    let errorMessage: string | undefined;
    let threadRoot: { externalId: string; meta?: Record<string, string> } | undefined;
    try {
      const result = await sendToChannel({ row, teamName: row.name, payload: sent });
      if (result.success) {
        threadRoot = result.threadRoot;
      } else {
        errorMessage = extractErrorMessage(result.error ?? "Delivery failed");
      }
    } catch (error) {
      errorMessage = extractErrorMessage(error);
    }
    const at = now();
    await database
      .update(schema.notificationTeamDeliveries)
      .set({
        status: errorMessage === undefined ? "success" : "failure",
        errorMessage: errorMessage ?? null,
        attemptedAt: at,
      })
      .where(eq(schema.notificationTeamDeliveries.id, claim.id));
    await database
      .update(schema.notificationTeamChannels)
      .set(
        errorMessage === undefined
          ? { lastDeliveredAt: at, lastError: null }
          : { lastError: errorMessage.slice(0, 1000) },
      )
      .where(eq(schema.notificationTeamChannels.id, row.id));
    if (thread && errorMessage === undefined) {
      if (threadRoot) {
        await database
          .insert(schema.notificationTeamThreadMessages)
          .values({
            threadKey: thread.key,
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
      } else if (root) {
        await database
          .update(schema.notificationTeamThreadMessages)
          .set({ updatedAt: at })
          .where(
            and(
              eq(schema.notificationTeamThreadMessages.threadKey, thread.key),
              eq(schema.notificationTeamThreadMessages.teamChannelId, row.id),
            ),
          );
      }
    }
    return errorMessage === undefined;
  };

  return {
    authorize,
    authorizeChannel,
    canManage,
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
    prune,
  };
}

export type TeamChannelService = ReturnType<typeof createTeamChannelService>;
