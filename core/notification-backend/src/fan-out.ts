import { randomUUID } from "node:crypto";
import type { NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import type { JobSpec, SafeDatabase } from "@checkstack/backend-api";
import { mapWithConcurrency } from "./concurrency";
import { recordDeliveryAttempt } from "./delivery-attempts";
import type { ThreadStore } from "./delivery-stores";
import type { ExternalDelivery, PreparedStrategyConfig } from "./external-delivery";
import {
  TeamFanOutSchema,
  UserFanOutSchema,
  type FanOutClaim,
  type FanOutStore,
  type TeamFanOut,
  type UserFanOut,
  type UserFanOutRow,
} from "./fan-out-store";
import type * as schema from "./schema";

/** Finishes sends a crash or a database error interrupted. Runs on one pod. */
export const fanOutResumeJob = {
  id: "fan-out-resume",
  label: "Finish interrupted notifications",
  cron: "* * * * *",
} satisfies JobSpec;

/** People served at once by one fan-out. */
const RECIPIENT_CONCURRENCY = 25;
/** Interrupted fan-outs finished at once by one tick. */
const RESUME_CONCURRENCY = 10;
/** Most interrupted fan-outs one tick claims. */
const RESUME_LIMIT = 500;
/** Claims of one row in all, then its open channels are reported as failed. */
export const FAN_OUT_MAX_ATTEMPTS = 5;
/** An interrupted message older than this is not sent anymore. */
export const FAN_OUT_STALE_AFTER_MS = { normal: 60 * 60_000, page: 15 * 60_000 };

/** When to try an interrupted fan-out again: 30 s, 1 min, 2 min, 4 min. */
function retryAt({ now, attempts }: { now: Date; attempts: number }): Date {
  return new Date(now.getTime() + 30_000 * 2 ** (attempts - 1));
}

/** A channel that could not be tried yet, and why. */
export interface OpenChannel {
  strategyQualifiedId: string;
  error: string;
}

/** How far the send to one person got. */
export interface FanOutOutcome {
  open: OpenChannel[];
  /** Channels that took the message. */
  sent: string[];
  /** Not finished here: it is tried again, or another pod works on it. */
  unfinished: boolean;
}

export interface UserFanOutDeps {
  database: SafeDatabase<typeof schema>;
  store: FanOutStore;
  logger: Logger;
  strategyRegistry: NotificationStrategyRegistry;
  delivery: Pick<ExternalDelivery, "prepareFanOut" | "sendToUserChannels">;
  threads: Pick<ThreadStore, "hasNewerMessage">;
  preloadStrategyConfigs: (
    strategies: ReturnType<NotificationStrategyRegistry["getStrategies"]>,
  ) => Promise<Map<string, PreparedStrategyConfig>>;
  now?: () => Date;
}

/**
 * Sends one stored notification to its recipients' channels outside the app.
 * The caller holds the claim on every row it passes.
 */
export function createUserFanOut(deps: UserFanOutDeps) {
  const { store, logger, delivery } = deps;
  const clock = deps.now ?? (() => new Date());

  const sendOne = async ({
    row,
    token,
    fanOut,
    context,
    preparedConfigs,
  }: {
    row: UserFanOutRow;
    token: string;
    fanOut: UserFanOut;
    context: Awaited<ReturnType<ExternalDelivery["prepareFanOut"]>>;
    preparedConfigs: Map<string, PreparedStrategyConfig>;
  }): Promise<FanOutOutcome> => {
    const { message, thread } = fanOut;
    const { title, body, importance, alertType, urgency, onCall, stage, callFlowId, teamId } = message;
    let open: OpenChannel[] = [];
    let sent: string[] = [];
    let problem: string | undefined;
    try {
      if (!(await store.renew({ id: row.id, claim: { token, now: clock() } }))) {
        return { open, sent, unfinished: true };
      }
      const resumed = row.attempts > 1;
      if (
        resumed &&
        thread &&
        (await deps.threads.hasNewerMessage({
          threadKey: thread.key,
          userId: row.userId,
          notificationId: row.notificationId,
        }))
      ) {
        // "Down" must not arrive after "recovered".
        await store.finish({ ids: [row.id], token });
        return { open, sent, unfinished: false };
      }
      const outcome = await delivery.sendToUserChannels({
        userId: row.userId,
        notificationId: row.notificationId,
        notification: {
          title,
          body,
          details: fanOut.details,
          importance,
          ...(alertType ? { alertType } : {}),
          ...(urgency ? { urgency } : {}),
          ...(onCall ? { onCall } : {}),
          ...(stage ? { stage } : {}),
          ...(callFlowId ? { callFlowId } : {}),
          ...(teamId ? { teamId } : {}),
          ...(message.references ? { references: message.references } : {}),
          ...(message.timeZone ? { timeZone: message.timeZone } : {}),
        },
        preparedConfigs,
        qualifiedAction: message.action,
        qualifiedSubjects: message.subjects,
        rich: {
          source: message.source,
          fields: message.fields,
          imageUrl: message.imageUrl,
          timestamp: message.timestamp,
        },
        fanOut: context,
        ...(resumed
          ? { skip: await store.settledChannels({ notificationId: row.notificationId }) }
          : {}),
      });
      open = outcome.failed;
      sent = outcome.sent;
    } catch (error) {
      problem = extractErrorMessage(error);
    }
    try {
      if (problem === undefined && open.length === 0) {
        await store.finish({ ids: [row.id], token });
        return { open, sent, unfinished: false };
      }
      const reason = problem ?? open.map((channel) => channel.error).join("; ");
      if (row.attempts < FAN_OUT_MAX_ATTEMPTS) {
        logger.warn(
          `[fan-out] Notification ${row.notificationId} is not sent everywhere yet, trying again: ${reason}`,
        );
        await store.release({
          ids: [row.id],
          token,
          retryAt: retryAt({ now: clock(), attempts: row.attempts }),
        });
        return { open, sent, unfinished: true };
      }
      logger.error(
        `[fan-out] Giving up on notification ${row.notificationId}: ${reason}`,
      );
      for (const channel of open) {
        await recordDeliveryAttempt({
          database: deps.database,
          logger,
          row: {
            notificationId: row.notificationId,
            strategyQualifiedId: channel.strategyQualifiedId,
            status: "failure",
            errorMessage: channel.error,
            durationMs: 0,
          },
        });
      }
      await store.finish({ ids: [row.id], token });
      // The failures are recorded, so nothing is open anymore.
      return { open: [], sent, unfinished: false };
    } catch (settleError) {
      // The claim runs out by itself and the row is picked up again.
      logger.error(
        `[fan-out] Could not settle notification ${row.notificationId}: ${extractErrorMessage(settleError)}`,
      );
      return { open, sent, unfinished: true };
    }
  };

  return {
    /**
     * Load what every recipient shares, then start sending. Rejects when that
     * loading failed; the rows are then free to be tried again at once. `done`
     * never rejects and tells how far each notification got.
     */
    async start({
      rows,
      token,
      fanOut,
    }: {
      rows: UserFanOutRow[];
      token: string;
      fanOut: UserFanOut;
    }): Promise<{ done: Promise<Map<string, FanOutOutcome>> }> {
      const ids = rows.map((row) => row.id);
      let preparedConfigs: Map<string, PreparedStrategyConfig>;
      let context: Awaited<ReturnType<ExternalDelivery["prepareFanOut"]>>;
      try {
        preparedConfigs = await deps.preloadStrategyConfigs(
          deps.strategyRegistry.getStrategies(),
        );
        if (preparedConfigs.size === 0) {
          await store.finish({ ids, token });
          return { done: Promise.resolve(new Map()) };
        }
        context = await delivery.prepareFanOut({
          recipients: rows.map((row) => row.userId),
          notificationIds: new Map(rows.map((row) => [row.userId, row.notificationId])),
          preparedConfigs,
          thread: fanOut.thread,
          acknowledge: fanOut.acknowledge,
        });
      } catch (error) {
        const attempts = Math.max(...rows.map((row) => row.attempts));
        await (attempts < FAN_OUT_MAX_ATTEMPTS
          ? store.release({ ids, token, retryAt: clock() })
          : store.finish({ ids, token })
        ).catch((settleError: unknown) => {
          logger.error(
            `[fan-out] Could not settle ${ids.length} notifications: ${extractErrorMessage(settleError)}`,
          );
        });
        throw error;
      }
      const done = mapWithConcurrency({
        items: rows,
        limit: RECIPIENT_CONCURRENCY,
        fn: async (row): Promise<[string, FanOutOutcome]> => [
          row.notificationId,
          await sendOne({ row, token, fanOut, context, preparedConfigs }),
        ],
      }).then((entries) => new Map(entries));
      return { done };
    },
  };
}

export type UserFanOutSender = ReturnType<typeof createUserFanOut>;

/** Sends one alert to team channels; `failedChannels` could not be tried. */
export type TeamDispatch = (args: {
  id: string;
  fanOut: TeamFanOut;
  /** When the alert was raised: the same time for every run of the send. */
  raisedAt: Date;
  /** This run finishes a send that an earlier one did not. */
  resumed: boolean;
}) => Promise<{ failedChannels: number }>;

/**
 * Run a claimed team fan-out and settle its row. Never rejects: the row is
 * picked up again when something went wrong.
 */
export async function runTeamFanOut({
  store,
  logger,
  dispatch,
  id,
  token,
  attempts,
  fanOut,
  raisedAt,
  resumed,
  now,
}: {
  store: FanOutStore;
  logger: Logger;
  dispatch: TeamDispatch;
  id: string;
  token: string;
  attempts: number;
  fanOut: TeamFanOut;
  raisedAt: Date;
  resumed: boolean;
  now: () => Date;
}): Promise<void> {
  try {
    let problem: string | undefined;
    try {
      const { failedChannels } = await dispatch({ id, fanOut, raisedAt, resumed });
      if (failedChannels > 0) problem = `${failedChannels} channel(s) could not be tried`;
    } catch (error) {
      problem = extractErrorMessage(error);
    }
    if (problem === undefined) {
      await store.finish({ ids: [id], token });
      return;
    }
    if (attempts < FAN_OUT_MAX_ATTEMPTS) {
      logger.warn(
        `[team-channels] Sending ${fanOut.alertTypeId} failed, trying again: ${problem}`,
      );
      await store.release({
        ids: [id],
        token,
        retryAt: retryAt({ now: now(), attempts }),
      });
      return;
    }
    logger.error(`[team-channels] Giving up on ${fanOut.alertTypeId}: ${problem}`);
    await store.finish({ ids: [id], token });
  } catch (error) {
    logger.error(
      `[team-channels] Could not settle the send of ${fanOut.alertTypeId}: ${extractErrorMessage(error)}`,
    );
  }
}

/** One tick: take over every fan-out whose claim ran out and finish it. */
export async function resumeFanOuts({
  store,
  users,
  dispatchTeam,
  logger,
  now,
}: {
  store: FanOutStore;
  users: UserFanOutSender;
  dispatchTeam: TeamDispatch;
  logger: Logger;
  now: () => Date;
}): Promise<{ resumed: number; dropped: number }> {
  const claim: FanOutClaim = { token: randomUUID(), now: now() };
  const { token } = claim;
  const rows = await store.claimDue({ claim, limit: RESUME_LIMIT });
  let dropped = 0;
  const drop = async ({ id, reason }: { id: string; reason: string }) => {
    dropped += 1;
    logger.warn(`[fan-out] Not finishing an interrupted notification: ${reason}`);
    await store.finish({ ids: [id], token });
  };
  await mapWithConcurrency({
    items: rows,
    limit: RESUME_CONCURRENCY,
    fn: async (row) => {
      try {
        if (row.attempts > FAN_OUT_MAX_ATTEMPTS) {
          await drop({ id: row.id, reason: "it was tried too often" });
          return;
        }
        const parsed =
          row.kind === "team"
            ? TeamFanOutSchema.safeParse(row.payload)
            : UserFanOutSchema.safeParse(row.payload);
        if (!parsed.success) {
          await drop({ id: row.id, reason: "its stored message cannot be read" });
          return;
        }
        const limitMs =
          FAN_OUT_STALE_AFTER_MS[parsed.data.message.urgency ?? "normal"];
        if (claim.now.getTime() - row.createdAt.getTime() > limitMs) {
          await drop({ id: row.id, reason: "it is too old" });
          return;
        }
        if (row.kind === "team") {
          await runTeamFanOut({
            store,
            logger,
            dispatch: dispatchTeam,
            id: row.id,
            token,
            attempts: row.attempts,
            fanOut: TeamFanOutSchema.parse(row.payload),
            raisedAt: row.createdAt,
            resumed: true,
            now,
          });
          return;
        }
        const { done } = await users.start({ rows: [row], token, fanOut: parsed.data });
        await done;
      } catch (error) {
        logger.error(
          `[fan-out] Could not finish an interrupted notification: ${extractErrorMessage(error)}`,
        );
      }
    },
  });
  return { resumed: rows.length - dropped, dropped };
}
