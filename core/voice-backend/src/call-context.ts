import { TimeZoneSchema } from "@checkstack/notification-common";
import {
  browserTimeZone,
  extractErrorMessage,
  type Logger,
} from "@checkstack/common";
import { CallFactsSchema } from "@checkstack/voice-common";
import { z } from "zod";

/** What a stored call knows about its alert besides what it says. */
export const CallContextSchema = z.object({
  /** The ids of the call's system and problem; for lookups, never spoken. */
  facts: CallFactsSchema.optional(),
  /** The zone the person set for their phone channel. */
  channelTimeZone: TimeZoneSchema.optional(),
  /** The zone of the on-call schedule the alert belongs to. */
  scheduleTimeZone: TimeZoneSchema.optional(),
});
export type CallContext = z.infer<typeof CallContextSchema>;

/** A stored context; a row from before it existed, or one that no longer fits, knows nothing. */
export function readCallContext({ stored }: { stored: unknown }): CallContext {
  const parsed = CallContextSchema.safeParse(stored ?? {});
  return parsed.success ? parsed.data : {};
}

/** Zones that only say "nobody set one up" when a server runs in them. */
const UNSET_SERVER_ZONES = new Set([
  "UTC",
  "Etc/UTC",
  "Etc/GMT",
  "GMT",
  "Etc/Universal",
  "Universal",
  "Zulu",
  "Etc/Zulu",
]);

/** The zone, or undefined when it is none. */
const valid = (zone: string | null | undefined) =>
  TimeZoneSchema.safeParse(zone).data;

/**
 * The time zone to tell a person local times in: the one set for their phone
 * channel, else a delivery schedule they saved, else the zone of the alert's
 * on-call schedule, else the server's when it was set to one. Else unknown. A
 * lookup that fails only costs the local time, never the call.
 */
export function createCalleeTimeZone({
  savedTimeZone,
  serverTimeZone = browserTimeZone,
  logger,
}: {
  savedTimeZone: (args: { userId: string }) => Promise<string | null>;
  serverTimeZone?: () => string;
  logger: Pick<Logger, "warn">;
}) {
  return async ({
    userId,
    channelTimeZone,
    scheduleTimeZone,
  }: {
    userId: string;
    channelTimeZone?: string;
    scheduleTimeZone?: string;
  }): Promise<string | undefined> => {
    const own = valid(channelTimeZone);
    if (own) return own;
    let saved: string | null = null;
    try {
      saved = await savedTimeZone({ userId });
    } catch (error) {
      logger.warn(
        `[voice] Could not read the time zone of a person on a call: ${extractErrorMessage(error)}`,
      );
    }
    const found = valid(saved) ?? valid(scheduleTimeZone);
    if (found) return found;
    const server = valid(serverTimeZone());
    return server && !UNSET_SERVER_ZONES.has(server) ? server : undefined;
  };
}
export type CalleeTimeZone = ReturnType<typeof createCalleeTimeZone>;
