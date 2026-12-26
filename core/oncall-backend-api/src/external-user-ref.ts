import { z } from "zod";

/**
 * A person as an external schedule provider knows them. Checkstack maps it to
 * a user by verified email (the same rule as identity linking), with a manual
 * mapping for misses. A provider that already knows the Checkstack user (the
 * native one) sets `checkstackUserId` and skips the mapping.
 */
export const ExternalUserRefSchema = z.object({
  /** The provider's own id of the person. */
  externalId: z.string().min(1).max(200),
  name: z.string().max(200).nullable(),
  email: z.string().max(320).nullable(),
  checkstackUserId: z.string().min(1).max(200).nullable().default(null),
});
export type ExternalUserRef = z.infer<typeof ExternalUserRefSchema>;

/** One stretch of one person being on call. `[start, end)`. */
export interface ProviderShift {
  userRef: ExternalUserRef;
  start: Date;
  end: Date;
}
