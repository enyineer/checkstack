import { z } from "zod";

/**
 * Per-secret rotation policy and state.
 *
 * `rotateEveryDays` is the policy (null = no policy). `rotatedAt` is
 * Checkstack's OWN record of the last rotation: it is stamped when a value is
 * created or rotated through Checkstack, and, for read-through backends
 * (Vault) whose values change outside Checkstack, when an operator marks the
 * secret as rotated. It never comes from the external store.
 */
export const MAX_ROTATE_EVERY_DAYS = 3650;

export const rotateEveryDaysSchema = z
  .number()
  .int()
  .min(1)
  .max(MAX_ROTATE_EVERY_DAYS)
  .nullable();

export const secretRotationStatusSchema = z.enum([
  /** No rotation policy. */
  "none",
  /** Rotated within the policy, not due soon. */
  "ok",
  /** Inside the last 10% of the interval (at least one day): rotate soon. */
  "due",
  /** Past the interval. */
  "overdue",
  /** A policy exists but Checkstack has no record of a rotation. */
  "unknown",
]);
export type SecretRotationStatus = z.infer<typeof secretRotationStatusSchema>;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Fraction of the interval before the deadline that counts as "due". */
export const ROTATION_DUE_FRACTION = 0.1;

/**
 * PURE: rotation status of one secret at `now`.
 */
export function computeSecretRotation({
  rotateEveryDays,
  rotatedAt,
  now,
}: {
  rotateEveryDays: number | null;
  rotatedAt: Date | null;
  now: Date;
}): { status: SecretRotationStatus; nextRotationAt: Date | null } {
  if (rotateEveryDays === null) return { status: "none", nextRotationAt: null };
  if (rotatedAt === null) return { status: "unknown", nextRotationAt: null };
  const intervalMs = rotateEveryDays * DAY_MS;
  const nextRotationAt = new Date(rotatedAt.getTime() + intervalMs);
  const remaining = nextRotationAt.getTime() - now.getTime();
  if (remaining < 0) return { status: "overdue", nextRotationAt };
  const dueWindow = Math.max(DAY_MS, intervalMs * ROTATION_DUE_FRACTION);
  if (remaining <= dueWindow) return { status: "due", nextRotationAt };
  return { status: "ok", nextRotationAt };
}
