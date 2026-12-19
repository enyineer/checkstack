import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { AiTool } from "@checkstack/ai-common";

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
>;
