import type { CallConversationEngine } from "@checkstack/voice-backend-api";
import { extractErrorMessage } from "@checkstack/common";
import {
  isCompiledListenNode,
  type CompiledCallFlow,
} from "@checkstack/voice-common";
import { readCallContext } from "./call-context";

/** Longest the reads ahead of a starting call may run. */
const READ_AHEAD_LIMIT_MS = 30_000;

/**
 * Let the assistant read ahead what the first question of a call will need, so
 * the answer does not wait for it. Only for a call that will actually ask the
 * assistant. Never fails the call.
 */
export async function readAheadForCall({
  call,
  engine,
  connectionId,
  log,
}: {
  call: {
    callId: string;
    userId: string;
    variables: Record<string, string>;
    /** The stored call context. */
    context: unknown;
    compiledFlow: Pick<CompiledCallFlow, "nodes">;
  };
  engine: CallConversationEngine | undefined;
  connectionId: () => Promise<string | undefined>;
  log: (message: string) => void;
}): Promise<void> {
  const listens = call.compiledFlow.nodes.some(
    (node) => isCompiledListenNode(node) && node.mode === "assistant",
  );
  if (!listens || !engine?.prepare) return;
  try {
    if ((await connectionId()) === undefined) return;
    const { facts } = readCallContext({ stored: call.context });
    await engine.prepare({
      callId: call.callId,
      calleeUserId: call.userId,
      variables: call.variables,
      ...(facts ? { facts } : {}),
      signal: AbortSignal.timeout(READ_AHEAD_LIMIT_MS),
    });
  } catch (error) {
    log(`Reading ahead failed: ${extractErrorMessage(error)}`);
  }
}
