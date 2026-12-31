import { z } from "zod";

/**
 * Limits and the omission vocabulary for captured pictures (a browser check's
 * per-step screenshots). They live here, in a leaf package, so the producer
 * (the browser worker's budgets) and the store (the run-capture cap) read the
 * SAME numbers: a producer that fits under the stored cap can never have a
 * picture silently dropped by the store.
 */

/** Most images one field may capture. */
export const CAPTURE_IMAGES_MAX_COUNT = 40;

/** Most encoded bytes the images of one field may total. */
export const CAPTURE_IMAGES_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Why a picture is missing:
 * - `too-large`: still above the per-picture limit at the lowest quality.
 * - `capture-failed`: the browser could not take it (a timeout, a page that kept navigating).
 * - `over-run-budget`: the run's pictures already used the whole byte or count budget.
 * - `page-closed`: the page was gone when the picture was due.
 * - `over-storage-limit`: the store's own cap (count or bytes) was reached.
 * - `unreadable`: the stored entry was not a valid picture.
 */
export const IMAGE_OMISSION_REASONS = [
  "too-large",
  "capture-failed",
  "over-run-budget",
  "page-closed",
  "over-storage-limit",
  "unreadable",
] as const;
export const ImageOmissionReasonSchema = z.enum(IMAGE_OMISSION_REASONS);
export type ImageOmissionReason = z.infer<typeof ImageOmissionReasonSchema>;

/** Longest explanation of an omission ("larger than the 150 KB limit"). */
export const IMAGE_OMISSION_MESSAGE_MAX = 300;

/** A picture that is missing, with the reason and a sentence for the viewer. */
export const ImageOmissionSchema = z.object({
  reason: ImageOmissionReasonSchema,
  message: z.string().max(IMAGE_OMISSION_MESSAGE_MAX),
});
export type ImageOmission = z.infer<typeof ImageOmissionSchema>;

/** The text a placeholder tile shows. */
export function omissionTileText({ message }: { message: string }): string {
  return `No screenshot: ${message}`;
}
