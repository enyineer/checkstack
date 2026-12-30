import { ORPCError } from "@orpc/server";
import {
  compileCallFlow,
  FlowCompileError,
  type FlowNodeRegistry,
} from "@checkstack/voice-backend-api";
import {
  defaultCallFlowGraph,
  FlowLanguageSchema,
  type CompiledCallFlow,
  type FlowGraph,
} from "@checkstack/voice-common";

/**
 * Compile the flow a call runs. A draft the author is trying (a test call)
 * that cannot be compiled is a bad request: it is theirs to fix. A SAVED flow
 * that cannot run (a node type left with its plugin) must not silence the page
 * it was meant to deliver: the call runs the built-in default flow instead
 * (`flowId` null), and `onFallback` tells the log why.
 */
export async function compileForCall({
  graph,
  flowId,
  isDraft,
  locale,
  variables,
  nodes,
  onFallback,
}: {
  graph: FlowGraph;
  /** The stored flow's id; null for a draft or the built-in default. */
  flowId: string | null;
  isDraft: boolean;
  locale: string;
  variables: Record<string, string>;
  nodes: FlowNodeRegistry;
  onFallback: (args: { reason: string }) => void;
}): Promise<{ compiled: CompiledCallFlow; flowId: string | null }> {
  const compile = ({ candidate, id }: { candidate: FlowGraph; id: string }) =>
    compileCallFlow({
      flow: { id, graph: candidate },
      locale,
      variables,
      nodes,
    });
  try {
    return {
      compiled: await compile({ candidate: graph, id: flowId ?? "built-in" }),
      flowId,
    };
  } catch (error) {
    if (!(error instanceof FlowCompileError)) throw error;
    if (isDraft)
      throw new ORPCError("BAD_REQUEST", {
        message: `The call flow cannot run: ${error.message}`,
      });
    onFallback({ reason: error.message });
    return {
      compiled: await compile({
        candidate: defaultCallFlowGraph({
          language: FlowLanguageSchema.catch("en").parse(locale),
        }),
        id: "built-in",
      }),
      flowId: null,
    };
  }
}
