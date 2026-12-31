import type { RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import type { SafeDatabase } from "@checkstack/backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import { and, gte, inArray, sql } from "drizzle-orm";
import * as schema from "./schema";
import { configOrDefaults, type StrategyService } from "./strategy-service";

/**
 * Whether a channel has every setting it needs to deliver. The one answer for
 * the whole product: a setting with a default is not missing, and a channel
 * whose settings are optional in the form but needed to send (`isConfigured`)
 * says so itself.
 */
export function isChannelConfigured({
  strategy,
  stored,
}: {
  strategy: Pick<RegisteredNotificationStrategy, "config" | "isConfigured">;
  /** The saved settings, or undefined when nothing was saved. */
  stored: unknown;
}): boolean {
  const config = configOrDefaults({ schema: strategy.config, stored });
  if (config === undefined) return false;
  return strategy.isConfigured?.({ config }) ?? true;
}

/**
 * The channels an admin enabled and set up, with their settings, in one read.
 * One whose stored settings cannot be read is left out: nothing can be sent
 * through it, and it must not take the others down.
 */
export async function enabledStrategies({
  strategies,
  strategyService,
}: {
  strategies: RegisteredNotificationStrategy[];
  strategyService: Pick<StrategyService, "getStrategySettings">;
}): Promise<Array<{ strategy: RegisteredNotificationStrategy; config: unknown }>> {
  const settings = await strategyService.getStrategySettings({ strategies });
  return strategies.flatMap((strategy) => {
    const stored = settings.get(strategy.qualifiedId);
    if (!stored || !stored.meta.enabled || stored.unreadable) return [];
    const config = configOrDefaults({ schema: strategy.config, stored: stored.config });
    return config === undefined ? [] : [{ strategy, config }];
  });
}

/** Why a channel whose stored settings are broken does not deliver. */
export const UNREADABLE_CHANNEL_SETTINGS =
  "The saved settings cannot be read. Enter them again and save.";

/** What the last deliveries of a channel say about it. */
export type ChannelDeliveryState =
  /** Nothing was sent lately. */
  { state: "unknown" } | { state: "working" } | { state: "failing"; reason: string };

/** How far back a delivery still says something about the channel. */
const RECENT_MS = 7 * 24 * 3_600_000;
/** This many failures in a row mean that the channel does not work. */
const FAILURES_IN_A_ROW = 3;

export interface RecentAttempt {
  strategyQualifiedId: string;
  status: "success" | "failure";
  errorMessage: string | null;
}

/**
 * One verdict per channel from its newest attempts (newest first). A single
 * failure between deliveries that arrive can be one person's wrong address, so
 * only a channel whose last deliveries all failed is failing.
 */
export function judgeDeliveries({
  attempts,
}: {
  attempts: readonly RecentAttempt[];
}): Map<string, ChannelDeliveryState> {
  const byChannel = Map.groupBy(
    // A message that was not needed was never sent: it says nothing about the channel.
    attempts.filter((attempt) => attempt.status === "failure" || !attempt.errorMessage),
    (attempt) => attempt.strategyQualifiedId,
  );
  return new Map(
    [...byChannel].map(([id, recent]): [string, ChannelDeliveryState] => {
      if (recent.some((attempt) => attempt.status === "success")) return [id, { state: "working" }];
      return [
        id,
        { state: "failing", reason: recent[0]?.errorMessage ?? "The last deliveries failed." },
      ];
    }),
  );
}

/**
 * How the channels did lately: one query for all of them. The list of channels
 * must open without it, so a failed read answers "unknown" for every channel.
 */
export async function loadDeliveryStates({
  database,
  logger,
  strategyIds,
  now,
}: {
  database: SafeDatabase<typeof schema>;
  logger: Logger;
  strategyIds: readonly string[];
  now: Date;
}): Promise<Map<string, ChannelDeliveryState>> {
  if (strategyIds.length === 0) return new Map();
  const table = schema.notificationDeliveryAttempts;
  try {
    const ranked = database.$with("ranked").as(
      database
        .select({
          strategyQualifiedId: table.strategyQualifiedId,
          status: table.status,
          errorMessage: table.errorMessage,
          rank: sql<number>`row_number() over (partition by ${table.strategyQualifiedId} order by ${table.attemptedAt} desc)`.as(
            "rank",
          ),
        })
        .from(table)
        .where(
          and(
            inArray(table.strategyQualifiedId, [...strategyIds]),
            gte(table.attemptedAt, new Date(now.getTime() - RECENT_MS)),
          ),
        ),
    );
    const attempts = await database
      .with(ranked)
      .select({
        strategyQualifiedId: ranked.strategyQualifiedId,
        status: ranked.status,
        errorMessage: ranked.errorMessage,
      })
      .from(ranked)
      .where(sql`${ranked.rank} <= ${FAILURES_IN_A_ROW}`)
      .orderBy(ranked.strategyQualifiedId, ranked.rank);
    return judgeDeliveries({ attempts });
  } catch (error) {
    logger.warn(
      `[delivery-channels] Could not read the last deliveries: ${extractErrorMessage(error)}`,
    );
    return new Map();
  }
}
