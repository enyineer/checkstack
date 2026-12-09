import { z } from "zod";

/**
 * Canonical schema for an opaque identifier a caller passes to a procedure
 * (a row id, a plugin-qualified type id, a strategy id, ...). Bounded so an
 * oversized value is rejected at the contract instead of reaching a query.
 * Chain `.describe(...)` to say where the caller finds the id.
 */
export const idSchema = z.string().min(1).max(255);
export type Id = z.infer<typeof idSchema>;
