import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";
import {
  EmailSubscribersHourlyQuotaSchema,
  StatusPageLayoutInputSchema,
  StatusPageSlugSchema,
  UpdateStatusPageThemeSchema,
  StatusPageVisibilitySchema,
} from "./schemas";

/** A status page title. */
export const StatusPageTitleSchema = z.string().trim().min(1).max(160);

/** Input of `createStatusPage`. */
export const CreateStatusPageInputSchema = z.object({
  title: StatusPageTitleSchema,
  slug: StatusPageSlugSchema,
  teamId: ResourceIdSchema.optional(),
  // Catalog environment ids to publish; omit/empty = all environments.
  publishedEnvironmentIds: z.array(ResourceIdSchema).max(200).optional(),
});
export type CreateStatusPageInput = z.infer<typeof CreateStatusPageInputSchema>;

/** Input of `updateStatusPage`: every field but `id` is optional (omitted = unchanged). */
export const UpdateStatusPageInputSchema = z.object({
  id: ResourceIdSchema,
  title: StatusPageTitleSchema.optional(),
  slug: StatusPageSlugSchema.optional(),
  visibility: StatusPageVisibilitySchema.optional(),
  theme: UpdateStatusPageThemeSchema.optional(),
  draftLayout: StatusPageLayoutInputSchema.optional(),
  emailSubscriptionsEnabled: z.boolean().optional(),
  // Nullable: pass null to reset to the platform default; omit to leave
  // unchanged. Gated by the same `idParam: "id"` page-manage capability as
  // every other field on this proc (no new open surface).
  emailSubscribersHourlyQuota:
    EmailSubscribersHourlyQuotaSchema.nullable().optional(),
  // Toggle double-opt-in verification for new subscribers. Same page-manage
  // gate as every other field on this proc.
  emailVerificationRequired: z.boolean().optional(),
  // Catalog environment ids to publish. Pass an array to set the set (empty
  // array or null both mean "all environments"); omit to leave unchanged.
  // Same page-manage gate as every other field on this proc.
  publishedEnvironmentIds: z.array(ResourceIdSchema).max(200).nullable().optional(),
});
export type UpdateStatusPageInput = z.infer<typeof UpdateStatusPageInputSchema>;

/**
 * Input of the `statuspage.propose` AI tool: a whole status page draft. With
 * `statusPageId` it edits that page (fields left out keep their value;
 * `draftLayout` replaces the whole draft layout); without it, it creates a page
 * (then `title` and `slug` are required). Built from the update input so the
 * two can never disagree on a field.
 */
export const StatusPageProposeInputSchema = UpdateStatusPageInputSchema.omit({
  id: true,
}).extend({
  statusPageId: ResourceIdSchema.optional().describe(
    "Edit this status page (read it first with getStatusPage and send the complete new draftLayout). Omit to create a new page.",
  ),
  teamId: ResourceIdSchema.optional().describe(
    "Owning team of a NEW page; required when you hold no global status page manage rule.",
  ),
});
export type StatusPageProposeInput = z.infer<typeof StatusPageProposeInputSchema>;
