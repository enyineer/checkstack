import { z } from "zod";
import { rotateEveryDaysSchema, secretRotationStatusSchema } from "./rotation";

/**
 * Public metadata for a secret. NEVER carries the value — only the name,
 * a human description, provenance, and `hasValue` (whether a value is
 * currently stored). This is the only shape that crosses to a browser.
 */
export const secretMetadataSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** Whether a value is currently stored for this secret. */
  hasValue: z.boolean(),
  /** Qualified id of the backend that owns this secret (`<pluginId>.<id>`). */
  backend: z.string(),
  createdBy: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
  /**
   * True when the store does not say when the secret was created or changed.
   * `createdAt` and `updatedAt` are then the Unix epoch and must not be shown.
   */
  timesUnknown: z.boolean().optional(),
});

export type SecretMetadata = z.infer<typeof secretMetadataSchema>;

/**
 * A secret as listed to users: its metadata plus Checkstack's rotation policy
 * and state. `rotatedAt` is Checkstack's own record (see `./rotation.ts`), so
 * for a read-through backend it reflects rotations recorded in
 * Checkstack, not changes made directly in the external store.
 */
export const secretListItemSchema = secretMetadataSchema.extend({
  rotateEveryDays: rotateEveryDaysSchema,
  rotatedAt: z.date().nullable(),
  rotationStatus: secretRotationStatusSchema,
  nextRotationAt: z.date().nullable(),
});

export type SecretListItem = z.infer<typeof secretListItemSchema>;
