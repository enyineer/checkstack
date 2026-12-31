import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type { SpeechReply } from "@checkstack/voice-common";

/** A spoken answer the assistant is still working out (any pod may deliver it). */
export interface PendingAnswer {
  turn: number;
  stepId: string;
  transcript: string;
  confidence: number;
  startedAt: string;
  /** Set once the assistant is done; `reply` is absent when it takes no part. */
  answer?: { reply?: SpeechReply; answerMs: number };
  /** The short phrase last said during this wait. */
  filler?: { saidAt: string; longer: boolean };
}

/** How many short phrases of each list a call has said. */
export interface SaidFillers {
  first: number;
  longer: number;
}

/**
 * One row per call placed through Twilio: the durable half of the webhook
 * protocol. Twilio posts to whichever pod a load balancer picks, so what a
 * webhook needs to know (which turn comes next, what the last turn answered)
 * lives here. The call's flow and interpreter state stay in the voice
 * platform's call record and are read through the provider host.
 *
 * No credentials are stored.
 */
export const twilioCalls = pgTable(
  "twilio_calls",
  {
    /** Checkstack's call id (the idempotency key of `placeCall`). */
    callId: text("call_id").primaryKey(),
    /** Twilio's Call SID once the REST create succeeded; null while placing. */
    callSid: text("call_sid"),
    /**
     * The next webhook turn expected. Every TwiML answer carries the turn its
     * next request must use, so a replayed or duplicated request is told
     * apart from a new one.
     */
    turn: integer("turn").notNull().default(0),
    /** The TwiML sent for turn `turn - 1`: what a duplicate of that request gets again. */
    lastResponse: text("last_response"),
    /** `<status>:<sequence>` of status callbacks already applied. */
    seenStatuses: jsonb("seen_statuses")
      .$type<string[]>()
      .notNull()
      .default([]),
    /** The answer being worked out while the caller hears the thinking sound. */
    pending: jsonb("pending").$type<PendingAnswer>(),
    /** Counted so no phrase comes twice in a row, on whatever pod. */
    fillers: jsonb("fillers")
      .$type<SaidFillers>()
      .notNull()
      .default({ first: 0, longer: 0 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("twilio_calls_created_idx").on(table.createdAt)],
);

export type TwilioCallRow = typeof twilioCalls.$inferSelect;
