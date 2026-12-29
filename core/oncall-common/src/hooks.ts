import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";

export const PageRefPayload = {
  pageId: z.string(),
  systemId: z.string(),
  problemId: z.string().nullable(),
  title: z.string(),
};

/**
 * Where a page came from, as a hook payload carries it: an OPEN string. Today
 * it is `"problem"`, `"manual"` or `"automation"`, but a later release may add
 * a value, and an exhaustive subscriber of a closed enum would then break.
 * Subscribers MUST ignore (or treat as "other") a value they do not know.
 * Decision (K2): open string rather than an enum with a fallback, because a
 * queued delivery written by a newer release must still parse on an older pod.
 */
export const pageSourcePayloadSchema = z
  .string()
  .min(1)
  .max(40)
  .describe(
    'Where the page came from: "problem", "manual" or "automation" today. Unknown values must be ignored.',
  );

/** A page was raised (by a problem, a person or an automation). */
export const pageOpenedPayloadSchema = z.object({
  ...PageRefPayload,
  source: pageSourcePayloadSchema,
  /** Users reached by the first level. */
  userIds: z.array(z.string()),
});
export const pageOpenedHook = defineHook({
  plugin: pluginMetadata,
  outbox: true,
  id: "page.opened",
  version: 1,
  description: "An on-call alert was raised by a problem, a person or an automation.",
  payload: pageOpenedPayloadSchema,
});

/** Somebody acknowledged a page. Fires once per page. */
export const pageAcknowledgedPayloadSchema = z.object({
  ...PageRefPayload,
  userId: z.string(),
  userName: z.string().nullable(),
  via: z.string(),
  acknowledgedAt: z.string(),
});
export const pageAcknowledgedHook = defineHook({
  plugin: pluginMetadata,
  outbox: true,
  id: "page.acknowledged",
  version: 1,
  description: "Somebody acknowledged an on-call alert (fires once per alert).",
  payload: pageAcknowledgedPayloadSchema,
});

/** An on-call alert moved on to a later step (or the next pass) because nobody answered. */
export const pageEscalatedPayloadSchema = z.object({
  ...PageRefPayload,
  level: z.number().int(),
  cycle: z.number().int(),
  userIds: z.array(z.string()),
  /**
   * Why the page moved on: `"timeout"` (nobody answered in time) or
   * `"requested"` (somebody asked for it in a phone call). An open
   * string: ignore a value you do not know. Absent in events from older pods.
   */
  reason: z.string().optional(),
});
export const pageEscalatedHook = defineHook({
  plugin: pluginMetadata,
  outbox: true,
  id: "page.escalated",
  version: 1,
  description: "An on-call alert moved on to a later step or the next pass because nobody answered in time or somebody asked for it in a phone call.",
  payload: pageEscalatedPayloadSchema,
});

/** Somebody declined a page on a phone call. Fires once per person and level. */
export const pageDeclinedPayloadSchema = z.object({
  ...PageRefPayload,
  userId: z.string(),
  userName: z.string().nullable(),
  level: z.number().int(),
  cycle: z.number().int(),
});
export const pageDeclinedHook = defineHook({
  plugin: pluginMetadata,
  outbox: true,
  id: "page.declined",
  version: 1,
  description:
    "Somebody declined an on-call alert on a phone call (once per person and step).",
  payload: pageDeclinedPayloadSchema,
});

/** Nobody answered after the last level of the last pass. */
export const pageExpiredPayloadSchema = z.object(PageRefPayload);
export const pageExpiredHook = defineHook({
  plugin: pluginMetadata,
  outbox: true,
  id: "page.expired",
  version: 1,
  description: "Nobody answered an on-call alert after the last step of the last pass.",
  payload: pageExpiredPayloadSchema,
});

/** Who is on call for a schedule changed (a handoff, an override, an edit). */
export const onCallChangedPayloadSchema = z.object({
  scheduleId: z.string(),
  scheduleName: z.string(),
  previousUserIds: z.array(z.string()),
  currentUserIds: z.array(z.string()),
  previousNames: z.array(z.string()),
  currentNames: z.array(z.string()),
  /** Systems the schedule is attached to, directly or through their group or team (at most 200). */
  systemIds: z.array(z.string()),
  at: z.string(),
});
export const onCallChangedHook = defineHook({
  plugin: pluginMetadata,
  outbox: true,
  id: "on-call.changed",
  legacyIds: ["oncall.on-call-changed"],
  version: 1,
  description:
    "Who is on call for a schedule changed (a handoff, an override or an edit).",
  payload: onCallChangedPayloadSchema,
});
