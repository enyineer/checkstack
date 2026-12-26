import type {
  DeletesDeclaration,
  ProcedureWithMeta,
} from "@checkstack/common";

/**
 * A stand-in for a contract delete procedure in tests of fake kinds: a kind
 * with a `delete` must name the API procedure whose declared `deletes` the
 * registry runs after it (see `KindDeletion`). Without `deletes` nothing is
 * released.
 */
export function testDeleteProcedure({
  deletes,
}: { deletes?: DeletesDeclaration } = {}): ProcedureWithMeta {
  return {
    "~orpc": {
      meta: { userType: "user", access: [], ...(deletes ? { deletes } : {}) },
    },
  };
}
