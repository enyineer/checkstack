import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { AiTool } from "@checkstack/ai-common";
import type { AiNameSpec } from "@checkstack/common";

/**
 * A tool whose executors run with a Checkstack {@link AuthUser} principal and
 * receive a USER-SCOPED {@link RpcClient} (bound to the originating user) for any
 * plugin call - so handler-side authz + per-resource/team scoping always apply.
 */
export type RegisteredAiTool<TInput = unknown, TOutput = unknown> = AiTool<
  TInput,
  TOutput,
  AuthUser,
  RpcClient
> & {
  /**
   * How the confirm card names the records behind id fields of the input that
   * the platform cannot name by itself, keyed by field path (see
   * `AiWriteTool.names`). A card never shows a record id.
   */
  names?: Record<string, AiNameSpec>;
};
