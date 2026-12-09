import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/telemetry-common";

/** Id of a log stream, as returned by `logstream.listStreams`. */
export const LogStreamIdSchema = ResourceIdSchema.describe(
  "Id of the log stream. Find it with the list log streams tool.",
);

/** Id of a log pattern, as returned by `logstream.listPatterns`. */
export const LogPatternIdSchema = ResourceIdSchema.describe(
  "Id of the log pattern. Find it with the list log patterns tool.",
);

export type LogStreamId = z.infer<typeof LogStreamIdSchema>;
