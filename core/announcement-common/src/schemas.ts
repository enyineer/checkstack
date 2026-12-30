import { z } from "zod";
import { ResourceIdSchema, requiredMessage } from "@checkstack/common";

/**
 * Announcement severity determines the visual styling of the announcement.
 * - info: Blue/primary accent — general information
 * - warning: Amber — important notice
 * - critical: Red/destructive — urgent alert
 */
export const AnnouncementSeverityEnum = z.enum(["info", "warning", "critical"]);
export type AnnouncementSeverity = z.infer<typeof AnnouncementSeverityEnum>;

/**
 * Controls who can see the announcement.
 * - all: Everyone, including unauthenticated visitors
 * - authenticated: Only logged-in users
 */
export const AnnouncementVisibilityEnum = z.enum(["all", "authenticated"]);
export type AnnouncementVisibility = z.infer<typeof AnnouncementVisibilityEnum>;

/**
 * Controls where the announcement is displayed.
 * - banner: Global strip above the navbar on every page
 * - dashboard: Card at the top of Home (and in the Announcements dashboard widget)
 * - both: Displayed in both locations
 */
export const AnnouncementDisplayModeEnum = z.enum([
  "banner",
  "dashboard",
  "both",
]);
export type AnnouncementDisplayMode = z.infer<
  typeof AnnouncementDisplayModeEnum
>;

/**
 * Core announcement entity schema.
 */
export const AnnouncementSchema = z.object({
  id: z.string(),
  title: z.string(),
  message: z.string(),
  severity: AnnouncementSeverityEnum,
  visibility: AnnouncementVisibilityEnum,
  displayMode: AnnouncementDisplayModeEnum,
  active: z.boolean(),
  startsAt: z.date().optional(),
  expiresAt: z.date().optional(),
  /**
   * The account that wrote it. Empty in `getActiveAnnouncements` for a caller
   * who does not manage announcements.
   */
  createdBy: z.string(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type Announcement = z.infer<typeof AnnouncementSchema>;

/**
 * Input schema for creating an announcement.
 */
export const CreateAnnouncementInputSchema = z.object({
  title: z
    .string()
    .min(1, requiredMessage({ field: "title" }))
    .max(200)
    .describe("Short headline of the announcement."),
  message: z
    .string()
    .min(1, requiredMessage({ field: "message" }))
    .max(5000)
    .describe("Announcement body (Markdown)."),
  severity: AnnouncementSeverityEnum.describe("Visual urgency: info, warning or critical."),
  visibility: AnnouncementVisibilityEnum.describe("Who sees it: all visitors or only signed-in users."),
  displayMode: AnnouncementDisplayModeEnum.describe("Where it shows: banner, dashboard or both."),
  active: z.boolean().optional().default(true).describe("Whether the announcement is shown."),
  startsAt: z.date().optional().describe("Show from this time (ISO 8601). Omit to show immediately."),
  expiresAt: z.date().optional().describe("Hide after this time (ISO 8601). Omit to never expire."),
});

/**
 * Input schema for updating an announcement.
 */
export const UpdateAnnouncementInputSchema = z.object({
  id: ResourceIdSchema.describe("ID of the announcement to update."),
  title: z.string().min(1).max(200).optional().describe("New headline."),
  message: z.string().min(1).max(5000).optional().describe("New body (Markdown)."),
  severity: AnnouncementSeverityEnum.optional().describe("New severity."),
  visibility: AnnouncementVisibilityEnum.optional().describe("New audience."),
  displayMode: AnnouncementDisplayModeEnum.optional().describe("New display location."),
  active: z.boolean().optional().describe("Show or hide the announcement."),
  startsAt: z.date().nullable().optional().describe("Show from this time (ISO 8601). Omit to keep the saved time; null to show immediately."),
  expiresAt: z.date().nullable().optional().describe("Hide after this time (ISO 8601). Omit to keep the saved time; null to never expire."),
});
