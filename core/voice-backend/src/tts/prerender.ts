import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  builtInMessages,
  openingTexts,
  parseNodeConfig,
  type FlowNodeRegistry,
} from "@checkstack/voice-backend-api";
import {
  defaultCallFlowGraph,
  fillerTexts,
  FLOW_LANGUAGES,
  type FlowGraph,
} from "@checkstack/voice-common";
import { callFlows } from "../schema";
import type * as schema from "../schema";
import type { ClipStore } from "./clip-store";
import type { TtsService } from "../tts-service";

type Db = SafeDatabase<typeof schema>;

/** The owner of the prerendered clips of the built-in default flow and the interpreter's own messages. */
export const BUILT_IN_OWNER = "built-in";

export interface FixedText {
  text: string;
  locale: string;
}

/**
 * Every text of a flow that a call speaks, in every locale: what each node
 * type says it speaks (fixed `say` texts, an assistant node's fallback,
 * prompts, confirmations, closing texts). Texts with `{{variables}}` are
 * included; the renderer prepares only their fixed chunks. A node whose type
 * is not installed, or whose configuration does not parse, speaks nothing.
 */
export async function fixedTextsOf({
  graph,
  nodes,
}: {
  graph: FlowGraph;
  nodes: FlowNodeRegistry;
}): Promise<FixedText[]> {
  const out: FixedText[] = [];
  for (const node of graph.nodes) {
    const definition = nodes.get(node.type);
    if (!definition) continue;
    const parsed = await parseNodeConfig({ definition, node });
    if (!parsed.ok) continue;
    for (const texts of definition.spokenTexts({ config: parsed.config })) {
      for (const [locale, text] of Object.entries(texts ?? {})) {
        if (text.trim() !== "") out.push({ text, locale });
      }
    }
  }
  return out;
}

/** The texts the interpreter itself speaks. */
export function builtInTexts(): FixedText[] {
  return [
    ...FLOW_LANGUAGES.flatMap((locale) =>
      Object.values(builtInMessages({ locale })).map((text) => ({
        text,
        locale,
      })),
    ),
    // Heard while a call's first sentence is still being produced.
    ...openingTexts(),
    // Said while a reply takes long: only used when ready, so prepared ahead.
    ...fillerTexts(),
  ];
}

export interface Prerenderer {
  /** Render (or release) the clips of one flow. */
  flow(args: {
    flowId: string;
  }): Promise<{ chunks: number; synthesized: number }>;
  /** Render the built-in default flow and the interpreter's messages. */
  builtIn(): Promise<{ chunks: number; synthesized: number }>;
  /** Ids of every flow, to render them all again after a voice or pronunciation change. */
  allFlowIds(): Promise<string[]>;
  /** Release the pins of flows that no longer exist, and drop clips nobody used for a long time. */
  tidy(args: { now: Date }): Promise<{ released: number; dropped: number }>;
}

export function createPrerenderer({
  db,
  tts,
  clips,
  nodes,
}: {
  nodes: FlowNodeRegistry;
  db: Db;
  tts: Pick<TtsService, "prerender">;
  clips: ClipStore;
}): Prerenderer {
  const render = async ({
    owner,
    texts,
  }: {
    owner: string;
    texts: FixedText[];
  }) => {
    const result = await tts.prerender({ owner, texts });
    return { chunks: result.chunks, synthesized: result.synthesized };
  };
  return {
    async flow({ flowId }) {
      const [row] = await db
        .select({ graph: callFlows.graph })
        .from(callFlows)
        .where(eq(callFlows.id, flowId));
      if (!row) {
        await clips.unpin({ owner: flowId });
        return { chunks: 0, synthesized: 0 };
      }
      return render({
        owner: flowId,
        texts: await fixedTextsOf({ graph: row.graph, nodes }),
      });
    },
    builtIn: async () =>
      render({
        owner: BUILT_IN_OWNER,
        texts: [
          ...(await fixedTextsOf({ graph: defaultCallFlowGraph(), nodes })),
          ...builtInTexts(),
        ],
      }),
    async allFlowIds() {
      const rows = await db.select({ id: callFlows.id }).from(callFlows);
      return rows.map((row) => row.id);
    },
    async tidy({ now }) {
      const rows = await db.select({ id: callFlows.id }).from(callFlows);
      const existing = new Set(rows.map((row) => row.id));
      let released = 0;
      for (const owner of await clips.pinnedOwners()) {
        if (owner !== BUILT_IN_OWNER && !existing.has(owner)) {
          await clips.unpin({ owner });
          released += 1;
        }
      }
      return { released, dropped: await clips.sweep({ now }) };
    },
  };
}
