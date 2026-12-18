import { z } from "zod";

import { WIDGET_DATA_LIMITS } from "./limits";
import { widgetOpenUrlSchema } from "./links";

/**
 * The widget DTO ENVELOPE: what `resolveWidgetData` returns for one widget.
 *
 * The `data` field is the widget's own bounded payload, validated at runtime
 * against that widget's `dtoSchema` allow-list (the resolver lives in
 * `embed-backend`); the envelope adds the two fields every widget DTO carries
 * (`freshAt`, `openUrl`) plus the truncation flags, so a host can always show
 * "updated N ago" and an "Open in Checkstack" link, and can never mistake a
 * capped list for a complete one.
 */
export const widgetDataEnvelopeSchema = z.object({
  widgetId: z
    .string()
    .min(1)
    .max(WIDGET_DATA_LIMITS.maxIdLength)
    .describe("The widget the data was resolved for, from the surface's widget list."),
  data: z
    .record(z.string(), z.unknown())
    .describe(
      "The widget's bounded payload, shaped by that widget's own DTO allow-list (no internal ids).",
    ),
  dtoVersion: z
    .number()
    .int()
    .min(1)
    .describe("Version of the widget's `data` shape; a host branches on it when the shape changes."),
  freshAt: z.iso
    .datetime()
    .describe("When the underlying data was read, as an ISO 8601 timestamp."),
  openUrl: widgetOpenUrlSchema.describe(
    "Deep link back to the same data in Checkstack (\"Open in Checkstack\").",
  ),
  truncated: z
    .boolean()
    .describe("True when the widget capped the payload (for example more rows exist)."),
  hiddenCount: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Rows hidden by the viewer's access, when the widget can count them."),
});
export type WidgetDataEnvelope = z.infer<typeof widgetDataEnvelopeSchema>;
