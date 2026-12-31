import type {
  ProcedureMetadataBase,
  ProcedureWithMeta,
  Logger,
} from "@checkstack/common";
import type { Signal } from "@checkstack/signal-common";
import { emitProcedureSignals } from "./procedure-emits";
import { releaseDeletedGrants } from "./release-grants";
import type { AuthService } from "./types";

type BroadcastFn = <T>(args: {
  signal: Signal<T>;
  payload: T;
}) => Promise<void>;

/**
 * Who is driving a shared write: an RPC handler (`"rpc"`) or any other caller
 * inside the backend, such as a GitOps reconcile (`"internal"`).
 *
 * A procedure's DECLARED effects (`meta.emits`, `meta.deletes`) are run by
 * `autoAuthMiddleware` after an RPC handler succeeds. A shared service function
 * that is also called outside RPC takes the caller so it can run those same
 * declared effects itself for an `"internal"` caller, from the SAME
 * declaration, and never twice for an `"rpc"` caller.
 */
export type WriteCaller = "rpc" | "internal";

type DeclaredEffectsArgs = {
  input: unknown;
  output: unknown;
  broadcast: BroadcastFn | undefined;
  auth: Pick<AuthService, "deleteObjectRelations"> | undefined;
  logger: Logger;
};

/**
 * Run declared effects (`deletes`: release the deleted objects' team grants;
 * `emits`: broadcast the signals) after a successful write. The ONE routine
 * behind both `autoAuthMiddleware` and {@link runDeclaredProcedureEffects}.
 *
 * Best-effort: a failure is logged, never thrown, because the write is already
 * committed.
 */
export async function runDeclaredEffects({
  declared: { deletes, emits },
  input,
  output,
  broadcast,
  auth,
  logger,
}: DeclaredEffectsArgs & {
  declared: Pick<ProcedureMetadataBase, "deletes" | "emits">;
}): Promise<void> {
  if (deletes) {
    if (auth) {
      await releaseDeletedGrants({ deletes, input, output, auth, logger });
    } else {
      logger.warn(
        "Procedure declares deletes but no auth service was given; the grants are left to the orphan sweep.",
      );
    }
  }
  if (emits) {
    await emitProcedureSignals({ emits, input, output, broadcast, logger });
  }
}

/**
 * Run the effects a contract procedure DECLARES in its metadata for a write
 * that did not go through the RPC framework (a GitOps reconcile, for
 * example). It is the exact routine `autoAuthMiddleware` runs after a
 * successful handler, so an RPC call and an internal call of the same write
 * have identical declared side effects.
 */
export async function runDeclaredProcedureEffects({
  procedure,
  ...rest
}: DeclaredEffectsArgs & { procedure: ProcedureWithMeta }): Promise<void> {
  await runDeclaredEffects({ declared: procedure["~orpc"].meta, ...rest });
}
