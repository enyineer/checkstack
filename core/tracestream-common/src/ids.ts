import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/telemetry-common";

/** Max characters of a W3C trace id (32 hex) plus slack for foreign formats. */
export const MAX_TRACE_ID_CHARS = 128;
/** Max characters of a `service.name` filter value. */
export const MAX_SERVICE_NAME_CHARS = 256;
/** Max characters of a span (operation) name filter value. */
export const MAX_SPAN_NAME_CHARS = 1024;

/** Id of a trace stream, as returned by `tracestream.listStreams`. */
export const TraceStreamIdSchema = ResourceIdSchema.describe(
  "Id of the trace stream. Find it with the list trace streams tool.",
);

/** A trace id (hex string). */
export const TraceIdSchema = z
  .string()
  .min(1)
  .max(MAX_TRACE_ID_CHARS)
  .describe(
    "Trace id. Find it with the search traces tool.",
  );

/** A `service.name` value. */
export const ServiceNameSchema = z
  .string()
  .min(1)
  .max(MAX_SERVICE_NAME_CHARS)
  .describe(
    "Service name. List them with the list services tool.",
  );

/** A span (operation) name. */
export const SpanNameSchema = z
  .string()
  .min(1)
  .max(MAX_SPAN_NAME_CHARS)
  .describe("Span (operation) name. List them with the list operations tool.");
