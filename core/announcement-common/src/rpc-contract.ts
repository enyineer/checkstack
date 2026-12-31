import { z } from "zod";
import { createClientDefinition, proc,
  ResourceIdSchema,
} from "@checkstack/common";
import { announcementAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { emitsSignal } from "@checkstack/signal-common";
import { ANNOUNCEMENT_UPDATED } from "./signals";
import {
  AnnouncementSchema,
  CreateAnnouncementInputSchema,
  UpdateAnnouncementInputSchema,
} from "./schemas";

export const announcementContract = {
  // ---------------------------------------------------------------------------
  // Public endpoints
  // ---------------------------------------------------------------------------

  /**
   * Get currently active announcements.
   * Public endpoint — anyone can read active announcements.
   * If the caller is authenticated, dismissed announcements are excluded.
   * `createdBy` is empty unless the caller manages announcements.
   */
  getActiveAnnouncements: proc({
    ai: {
      label: "Get active announcements",
      effect: "read",
      description:
        "List the announcements currently shown to users (active and within their schedule). Dismissed ones are hidden unless includeDismissed is set.",
    },
    userType: "public",
    access: [],
    accessNote: {
      summary:
        "Announcements for signed-in users are omitted for an anonymous caller. The author (`createdBy`) is empty unless the caller can MANAGE announcements or is a trusted service.",
    },
  })
    .input(
      z
        .object({
          /** If true, include dismissed announcements in the result. */
          includeDismissed: z
            .boolean()
            .optional()
            .describe("Also return announcements the caller already dismissed."),
        })
        .optional(),
    )
    .output(z.object({ announcements: z.array(AnnouncementSchema) })),

  // ---------------------------------------------------------------------------
  // Authenticated user endpoints
  // ---------------------------------------------------------------------------

  /**
   * Dismiss an announcement for the current user.
   * Records a server-side dismissal so the announcement won't appear again.
   */
  dismissAnnouncement: proc({
    ai: {
      label: "Dismiss announcement",
      effect: "mutate",
      names: {
        id: { noun: "announcement", read: { procedure: "getActiveAnnouncements", partial: true, items: "announcements" } },
      },
      description:
        "Dismiss an announcement for the calling user so it is no longer shown to them. Find the id with {{tool:announcement.getActiveAnnouncements}}.",
    },
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("ID of the announcement to dismiss."),
      }),
    )
    .output(z.void()),

  // ---------------------------------------------------------------------------
  // Admin endpoints
  // ---------------------------------------------------------------------------

  /** List all announcements regardless of active/temporal state (admin view). */
  listAllAnnouncements: proc({
    ai: {
      label: "List all announcements",
      effect: "read",
      description:
        "List every announcement regardless of whether it is active or scheduled, including its display order. Use this to find an announcement id for editing or deleting.",
    },
    userType: "authenticated",
    access: [announcementAccess.manage],
  }).output(z.object({ announcements: z.array(AnnouncementSchema) })),

  /** Create a new announcement. */
  createAnnouncement: proc({
    ai: {
      label: "Create announcement",
      effect: "mutate",
      description:
        "Create an announcement that is shown to users, optionally scheduled and styled. It is visible to users once active.",
    },
    emits: emitsSignal({
      signal: ANNOUNCEMENT_UPDATED,
      payload: ({ output }: { input: unknown; output: { id: string } }) => ({
        announcementId: output.id,
        action: "created",
      }),
    }),
    userType: "authenticated",
    access: [announcementAccess.manage],
  })
    .input(CreateAnnouncementInputSchema)
    .output(AnnouncementSchema),

  /** Update an existing announcement. */
  updateAnnouncement: proc({
    ai: {
      label: "Update announcement",
      effect: "mutate",
      names: {
        id: { noun: "announcement", read: { procedure: "listAllAnnouncements", items: "announcements" } },
      },
      description:
        "Update an existing announcement's content, style or schedule. Find the id with {{tool:announcement.listAllAnnouncements}}.",
    },
    emits: emitsSignal({
      signal: ANNOUNCEMENT_UPDATED,
      payload: ({ output }: { input: unknown; output: { id: string } }) => ({
        announcementId: output.id,
        action: "updated",
      }),
    }),
    userType: "authenticated",
    access: [announcementAccess.manage],
  })
    .route({ method: "PATCH" })
    .input(UpdateAnnouncementInputSchema)
    .output(AnnouncementSchema),

  /** Delete an announcement permanently. */
  deleteAnnouncement: proc({
    ai: {
      label: "Delete announcement",
      effect: "destructive",
      names: {
        id: { noun: "announcement", read: { procedure: "listAllAnnouncements", items: "announcements" } },
      },
      description:
        "Permanently delete an announcement. Find the id with {{tool:announcement.listAllAnnouncements}}.",
    },
    userType: "authenticated",
    access: [announcementAccess.manage],
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("ID of the announcement to delete."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Persist a new operator-defined display order.
   * `orderedIds` is the complete list of announcement ids in the desired order;
   * each announcement's position becomes its index in the array.
   */
  reorderAnnouncements: proc({
    ai: {
      label: "Reorder announcements",
      effect: "mutate",
      names: {
        orderedIds: { noun: "announcement", read: { procedure: "listAllAnnouncements", items: "announcements" } },
      },
      description:
        "Set the display order of announcements by passing the complete list of announcement ids in the desired order. Get the ids with {{tool:announcement.listAllAnnouncements}}.",
    },
    emits: emitsSignal({
      signal: ANNOUNCEMENT_UPDATED,
      payload: ({ input }: { input: { orderedIds: string[] }; output: unknown }) => ({
        announcementId: input.orderedIds[0],
        action: "reordered",
      }),
    }),
    userType: "authenticated",
    access: [announcementAccess.manage],
  })
    .input(
      z.object({
        orderedIds: z.array(ResourceIdSchema)
          .min(1)
          .max(500)
          .describe("Every announcement id, in the desired display order."),
      }),
    )
    .output(z.object({ success: z.boolean() })),
};

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(AnnouncementApi);
export const AnnouncementApi = createClientDefinition({ plugin: pluginMetadata, contract: announcementContract });
