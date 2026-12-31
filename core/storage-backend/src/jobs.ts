import { z } from "zod";
import type { JobSpec, WorkerSpec } from "@checkstack/backend-api";
import { StorageSizeClassSchema } from "@checkstack/storage-common";

/**
 * Moves one size class's objects onto its chosen adapter, on exactly one pod.
 * The payload names the class and a nonce (a resumed move is a new job id).
 * Persisted strings: queue and consumer group derive from the id
 * (`storage-move`). Retries are 0: the move store records the failure and a
 * resume re-derives the remaining work from the object index.
 */
export const moveWorker = { id: "move", label: "Move files to another storage option", staleAfterSeconds: "never", retries: 0 } satisfies WorkerSpec;

export const MovePayloadSchema = z.object({
  sizeClass: StorageSizeClassSchema,
  nonce: z.string().min(1).max(64),
});

/** Daily clean-up of unreferenced objects in every namespace that lists its references. */
export const gcJob = {
  id: "gc",
  label: "Delete unused files",
  intervalSeconds: 24 * 60 * 60,
} satisfies JobSpec;

/** Every minute: resume a move whose pod died (its heartbeat stopped). */
export const resumeMovesJob = {
  id: "resume-moves",
  label: "Continue a file move that stopped",
  intervalSeconds: 60,
} satisfies JobSpec;
