import { ORPCError } from "@orpc/server";
import type { GitOpsLockDeclaration } from "@checkstack/common";

/**
 * Answers "is this object managed by a GitOps repository?". Provided by the
 * GitOps plugin (`coreServices.gitopsLock`); absent when it is not loaded, in
 * which case nothing is locked.
 */
export interface GitOpsLockService {
  /** Whether the object has GitOps provenance (so manual edits are refused). */
  isLocked(params: {
    /** Namespace of the kind; Checkstack's own when left out. */
    namespace?: string;
    kind: string;
    entityId: string;
  }): Promise<boolean>;
}

function readPath({ source, path }: { source: unknown; path: string }): unknown {
  let current: unknown = source;
  for (const segment of path.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/**
 * The object a call to a `gitops`-declaring procedure touches, read from the
 * declared input path. PURE. `undefined` when the input carries no id there
 * (the procedure's own input validation owns that failure).
 */
export function lockedObjectOf({
  gitops,
  input,
}: {
  gitops: GitOpsLockDeclaration;
  input: unknown;
}): { namespace?: string; kind: string; entityId: string } | undefined {
  const value = readPath({ source: input, path: gitops.idParam });
  if (typeof value !== "string" || value === "") return undefined;
  return {
    ...(gitops.namespace === undefined ? {} : { namespace: gitops.namespace }),
    kind: gitops.kind,
    entityId: value,
  };
}

/**
 * Refuse a call that would change a GitOps-managed object (see
 * `ProcedureMetadata.gitops`). Throws `FORBIDDEN` with the message every
 * locked write has always carried; resolves when the object is not managed (or
 * no lock service exists).
 */
export async function assertNotGitOpsLocked({
  gitops,
  input,
  lock,
}: {
  gitops: GitOpsLockDeclaration;
  input: unknown;
  lock: GitOpsLockService | undefined;
}): Promise<void> {
  if (!lock) return;
  const object = lockedObjectOf({ gitops, input });
  if (!object) return;
  if (await lock.isLocked(object)) {
    throw new ORPCError("FORBIDDEN", {
      message: `${object.kind} is managed in Git. Change it in the repository.`,
    });
  }
}
