import { defineSettings } from "@checkstack/common";
import { UpdateCheckResultSchema } from "@checkstack/updates-common";
import { z } from "zod";

/**
 * The internal state of the update check: the last result and the last
 * version that was notified, so a version is never notified twice. No
 * procedures of its own (an internal store): the backend reads and writes it
 * with `coreServices.settings`, and the UI sees the last result through
 * `getStatus`.
 */
export const UpdatesStateSchema = z.object({
  lastCheck: UpdateCheckResultSchema.nullable(),
  lastNotifiedVersion: z.string().nullable(),
});
export type UpdatesState = z.infer<typeof UpdatesStateSchema>;

export const updatesStateSettings = defineSettings({
  id: "updates.state",
  version: 1,
  schema: UpdatesStateSchema,
  default: { lastCheck: null, lastNotifiedVersion: null },
});
