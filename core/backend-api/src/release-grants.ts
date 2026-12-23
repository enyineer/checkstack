import type {
  DeletesDeclaration,
  Logger,
} from "@checkstack/common";
import type { AuthService } from "./types";

function readPath({ source, path }: { source: unknown; path: string }): unknown {
  let current: unknown = source;
  for (const segment of path.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/** Per-id outcomes that mean "the object is gone" (grants are safe to drop). */
const GONE_STATUSES: ReadonlySet<string> = new Set(["deleted", "notFound"]);

/**
 * The ids whose grants a successful call to a `deletes`-declaring procedure
 * should drop. PURE: reads the declared input path (single id) or the declared
 * output list (`{ id, status }` per id, only `deleted` / `notFound`).
 */
export function resolveDeletedIds({
  deletes,
  input,
  output,
}: {
  deletes: DeletesDeclaration;
  input: unknown;
  output: unknown;
}): string[] {
  const ids = new Set<string>();
  if (deletes.idParam !== undefined) {
    const value = readPath({ source: input, path: deletes.idParam });
    if (typeof value === "string" && value !== "") ids.add(value);
    return [...ids];
  }
  const results = readPath({ source: output, path: deletes.resultsKey });
  if (!Array.isArray(results)) return [];
  for (const entry of results) {
    if (typeof entry !== "object" || entry === null) continue;
    const { id, status } = entry as { id?: unknown; status?: unknown };
    if (
      typeof id === "string" &&
      id !== "" &&
      typeof status === "string" &&
      GONE_STATUSES.has(status)
    ) {
      ids.add(id);
    }
  }
  return [...ids];
}

/**
 * Drop the team grants of the objects a procedure just deleted (see
 * `ProcedureMetadata.deletes`). Best-effort: the delete already succeeded, so an
 * auth failure is logged, never thrown (the boot/periodic orphan sweep cleans
 * whatever this misses).
 */
export async function releaseDeletedGrants({
  deletes,
  input,
  output,
  auth,
  logger,
}: {
  deletes: DeletesDeclaration;
  input: unknown;
  output: unknown;
  auth: Pick<AuthService, "deleteObjectRelations">;
  logger: Pick<Logger, "warn">;
}): Promise<void> {
  for (const objectId of resolveDeletedIds({ deletes, input, output })) {
    try {
      await auth.deleteObjectRelations({
        objectType: deletes.resourceType,
        objectId,
      });
    } catch (error) {
      logger.warn(
        `Failed to delete team grants of ${deletes.resourceType}:${objectId} after its deletion: ${String(error)}`,
      );
    }
  }
}
