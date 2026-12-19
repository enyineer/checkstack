import { z } from "zod";
import type { WorkerSpec } from "@checkstack/backend-api";

/**
 * Places ONE call on exactly one pod. Persisted strings: queue and consumer
 * group derive from the id (`voice-place-call`). The job id is the call id, so
 * a call is never queued twice; `runCall` also claims the row, so a duplicate
 * job does nothing. No retries: a retried placement could dial twice.
 */
export const placeCallWorker = {
  id: "place-call",
  retries: 0,
} satisfies WorkerSpec;

export const PlaceCallPayloadSchema = z.object({
  callId: z.string().min(1).max(64),
  /** Times a pod without ready speech engines deferred this call (see library/job-gate). */
  attempt: z.number().int().min(0).max(100).optional(),
});

/**
 * Renders the fixed texts of call flows ahead of time (the clips of a model voice),
 * on whichever pod takes the job. Retried when the voice is not ready on that
 * pod yet (the files are still installing).
 */
export const prerenderWorker = {
  id: "prerender-clips",
  retries: 5,
} satisfies WorkerSpec;

export const PrerenderPayloadSchema = z.discriminatedUnion("target", [
  z.object({ target: z.literal("flow"), flowId: z.string().min(1).max(64) }),
  z.object({ target: z.literal("built-in") }),
  /** Every flow and the built-ins: a voice, a pronunciation or the installed engines changed. */
  z.object({ target: z.literal("all") }),
]);

/** Drops idle clips and the pins of flows that were deleted. Hourly on one pod. */
export const tidyClipsJob = {
  id: "tidy-tts-clips",
  intervalSeconds: 3600,
} as const;
