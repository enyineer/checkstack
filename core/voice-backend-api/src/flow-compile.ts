import { isBrandedInstance } from "@checkstack/common";
import {
  FALLBACK_LOCALE,
  renderTemplate,
  resolveLocalized,
  type CallFlow,
  type CompiledCallFlow,
  type CompiledFlowNode,
  type FlowGraph,
} from "@checkstack/voice-common";
import { parseNodeConfig } from "./flow-config";
import type { FlowNodeCompileContext, FlowNodeRegistry } from "./flow-node";

/** Texts the interpreter itself speaks, per locale. */
const BUILT_IN_MESSAGES: Record<string, CompiledCallFlow["messages"]> = {
  en: {
    invalidKey: "Sorry, that key is not valid.",
    notUnderstood: "Sorry, I didn't catch that.",
    notUnderstoodAgain: "Sorry, I still didn't catch that. Could you say it in other words?",
    technicalFailure: "Sorry, something went wrong on my side. Please ask me again.",
    technicalFailureAgain: "Something went wrong again, sorry.",
    keysHint: "You can also use the keys.",
    followUp: "Anything else?",
    followUpWithKeys: "Anything else? Just say it, or press a key.",
    goodbye: "Goodbye.",
    stillOpen: "The alert stays open.",
    confirmAcknowledge: "Shall I mark the alert as taken?",
  },
  de: {
    invalidKey: "Entschuldigung, diese Taste ist nicht gültig.",
    notUnderstood: "Entschuldigung, das habe ich nicht verstanden.",
    notUnderstoodAgain: "Leider habe ich das wieder nicht verstanden. Sagen Sie es gern mit anderen Worten.",
    technicalFailure: "Entschuldigung, da ist bei mir etwas schiefgegangen. Fragen Sie bitte noch einmal.",
    technicalFailureAgain: "Es klappt gerade leider wieder nicht.",
    keysHint: "Sie können auch die Tasten benutzen.",
    followUp: "Noch etwas?",
    followUpWithKeys: "Noch etwas? Sagen Sie es einfach, oder drücken Sie eine Taste.",
    goodbye: "Auf Wiederhören.",
    stillOpen: "Der Alarm bleibt offen.",
    confirmAcknowledge: "Soll ich den Alarm als übernommen markieren?",
  },
};

const ABOUT_TEXT: Record<string, string> = {
  en: "This call is about: {about}.",
  de: "Es geht um: {about}.",
};

export function builtInMessages({
  locale,
  about,
}: {
  locale: string;
  /** What the call is about (the problem's title), for the second failure in a row. */
  about?: string;
}): CompiledCallFlow["messages"] {
  const language = BUILT_IN_MESSAGES[locale]
    ? locale
    : (locale.split("-")[0] ?? "");
  const messages =
    BUILT_IN_MESSAGES[language] ?? BUILT_IN_MESSAGES[FALLBACK_LOCALE]!;
  // The sentence brings its own full stop.
  let subject = about?.trim() ?? "";
  while (/[.!?]$/.test(subject)) subject = subject.slice(0, -1);
  if (!subject) return messages;
  const sentence = (
    ABOUT_TEXT[language] ?? ABOUT_TEXT[FALLBACK_LOCALE]!
  ).replace("{about}", () => subject);
  return {
    ...messages,
    technicalFailureAgain: `${messages.technicalFailureAgain} ${sentence}`,
  };
}

const FLOW_COMPILE_ERROR_BRAND = Symbol.for("checkstack.voice-backend-api.FlowCompileError");

/** A flow cannot be compiled: a node has a type that is not installed, or a configuration its type rejects. */
export class FlowCompileError extends Error {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [FLOW_COMPILE_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: FlowCompileError,
      brand: FLOW_COMPILE_ERROR_BRAND,
      value,
    });
  }

  readonly nodeId: string;

  constructor({ message, nodeId }: { message: string; nodeId: string }) {
    super(message);
    this.name = "FlowCompileError";
    this.nodeId = nodeId;
  }
}

/** The routes of a node: every edge leaving it, by output port. */
function routesOf({
  graph,
  nodeId,
}: {
  graph: FlowGraph;
  nodeId: string;
}): Record<string, string> {
  return Object.fromEntries(
    graph.edges
      .filter((edge) => edge.from.nodeId === nodeId)
      .map((edge) => [edge.from.port, edge.to]),
  );
}

/**
 * Resolve one locale, substitute the variables and fold edges into routes: the
 * flow a provider runs. Every node is compiled by its node type (looked up in
 * `nodes`), from its configuration migrated to the type's current version.
 * Throws {@link FlowCompileError} naming the node when a type is not installed
 * or a configuration does not parse.
 */
export async function compileCallFlow({
  flow,
  locale,
  variables,
  nodes,
  onInvalid = "throw",
}: {
  flow: Pick<CallFlow, "id" | "graph">;
  locale: string;
  variables: Record<string, string>;
  nodes: FlowNodeRegistry;
  /**
   * What a node that cannot be compiled does: `"throw"` (a flow a call runs)
   * or `"placeholder"` (a draft being previewed): the node is kept as a bare
   * node with an `invalid` field saying why.
   */
  onInvalid?: "throw" | "placeholder";
}): Promise<CompiledCallFlow> {
  const ctx: FlowNodeCompileContext = {
    locale,
    variables,
    render: ({ text }) =>
      renderTemplate({
        template: resolveLocalized({ text, locale }),
        variables,
      }),
  };
  const compiled = await Promise.all(
    flow.graph.nodes.map(async (node): Promise<CompiledFlowNode> => {
      const envelope = {
        id: node.id,
        type: node.type,
        routes: routesOf({ graph: flow.graph, nodeId: node.id }),
      };
      // `message` names ids for the log of a call that cannot start; `shown` is what the preview prints.
      const fail = ({
        message,
        shown,
      }: {
        message: string;
        shown: string;
      }): CompiledFlowNode => {
        if (onInvalid === "throw")
          throw new FlowCompileError({ message, nodeId: node.id });
        return { ...envelope, invalid: shown };
      };
      const definition = nodes.get(node.type);
      if (!definition) {
        return fail({
          message: `Node "${node.id}" has the type "${node.type}", which is not installed`,
          shown: "The plugin of this step is not installed",
        });
      }
      const parsed = await parseNodeConfig({ definition, node });
      if (!parsed.ok) {
        return fail({
          message: `Node "${node.id}" is not valid: ${parsed.problems.map((problem) => `${problem.path.join(".")} ${problem.message}`.trim()).join("; ")}`,
          shown: parsed.problems.map((problem) => problem.message).join(" "),
        });
      }
      return {
        ...definition.compile({ config: parsed.config, ctx }),
        ...envelope,
      };
    }),
  );
  return {
    flowId: flow.id,
    locale,
    messages: builtInMessages({
      locale,
      about: variables["problem.title"],
    }),
    entryNodeId: flow.graph.entryNodeId,
    nodes: compiled,
  };
}
