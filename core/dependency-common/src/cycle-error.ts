import { z } from "zod";

/**
 * The `data` of the error for a dependency that would close a circle. The
 * message names no system; a client reads the ids here and shows their names.
 */
export const DependencyCycleErrorDataSchema = z.object({
  code: z.literal("DEPENDENCY_CYCLE"),
  /** The systems of the circle, in order, the first repeated at the end. */
  systemIds: z.array(z.string()),
});

export type DependencyCycleErrorData = z.infer<typeof DependencyCycleErrorDataSchema>;
