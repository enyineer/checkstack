/**
 * The schema of a notification payload held for a digest (the jsonb
 * `payload` column of a held item). A held row is read back after it was
 * written, possibly by an older release, so it is PARSED, never cast: a row
 * that no longer matches is logged and skipped rather than sent malformed.
 *
 * The schema is compared with `NotificationPayload` at compile time in both
 * directions (`satisfies` below; the key-coverage check in
 * `held-payload.test.ts`), so a field added to the payload type that the
 * schema does not carry (and would silently strip) is a type error.
 */
import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { NotificationStageSchema } from "@checkstack/notification-common";
import { z } from "zod";

const ImportanceSchema = z.enum(["info", "warning", "critical"]);

export const HeldNotificationPayloadSchema = z.object({
  title: z.string(),
  body: z.string().optional(),
  importance: ImportanceSchema,
  action: z.object({ label: z.string(), url: z.string() }).optional(),
  subjects: z
    .array(
      z.object({
        kind: z.string(),
        id: z.string(),
        name: z.string(),
        url: z.string().optional(),
        status: z
          .enum(["healthy", "unhealthy", "degraded", "unknown"])
          .optional(),
      }),
    )
    .optional(),
  references: z
    .array(z.object({ kind: z.string(), id: z.string() }))
    .optional(),
  timeZone: z.string().optional(),
  fields: z
    .array(
      z.object({
        name: z.string(),
        value: z.string(),
        inline: z.boolean().optional(),
      }),
    )
    .optional(),
  source: z.string().optional(),
  timestamp: z.string().optional(),
  imageUrl: z.string().optional(),
  type: z.string(),
  alertType: z.string().optional(),
  thread: z
    .object({
      // Open: the platform may add a thread event, and a held row written by a
      // newer release must still parse.
      event: z.string().min(1).max(64),
      key: z.string().optional(),
      root: z
        .object({
          externalId: z.string(),
          meta: z.record(z.string(), z.string()).optional(),
        })
        .optional(),
    })
    .optional(),
  // A page is never held (see `decideDelivery`); accepted so the schema keeps
  // covering every payload key.
  urgency: z.enum(["normal", "page"]).optional(),
  onCall: z.boolean().optional(),
  stage: NotificationStageSchema.optional(),
  callFlowId: z.string().optional(),
  teamId: z.string().optional(),
  interactive: z
    .object({
      acknowledge: z
        .object({ actionId: z.string(), label: z.string().optional() })
        .optional(),
    })
    .optional(),
}) satisfies z.ZodType<NotificationPayload>;

export type HeldNotificationPayload = z.infer<
  typeof HeldNotificationPayloadSchema
>;
