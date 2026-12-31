import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  callRouter,
  callRouterError,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { Versioned, migrationChain } from "@checkstack/common";
import {
  compileCallFlow,
  defineFlowNodeType,
  flowNodeCatalogOf,
  flowNodeTypeInfoOf,
  interpretCall,
  normalizeFlowGraph,
  previewCallScript,
  validateFlowGraph,
} from "@checkstack/voice-backend-api";
import {
  FlowNodeTypeInfoSchema,
  createFlowNodeCatalog,
  initialInterpreterState,
  outputPortsOf,
  voiceAccess,
  type CallCommand,
  type FlowGraph,
  type FlowNode,
  type InterpreterEvent,
} from "@checkstack/voice-common";
import { createVoiceRouter } from "../router";
import {
  createBuiltInFlowNodeTypeRegistry,
  createFlowNodeTypeRegistry,
  flowNodeTypeExtensionFor,
  registerBuiltInFlowNodeTypes,
} from "./registry";

/**
 * THE FIXTURE PLUGIN. `flowtest` contributes ONE node type, `flowtest.menu`,
 * through the same extension point the voice plugin's own node types use. It
 * is a spoken menu: one output per choice (a list port derived from its
 * configuration), keys 1..n pick a choice, anything else goes to `other`. It
 * exists to prove a plugin's node type is compiled, validated, previewed and
 * run by the platform with no knowledge of its id. Never shipped.
 */
const MenuV2 = z.object({
  message: z.string().min(1, "Say what the menu asks").max(200),
  choices: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z]+$/, "A choice id is lowercase letters"),
        label: z.string().min(1).max(40),
      }),
    )
    .min(1)
    .max(9)
    .refine(
      (choices) =>
        new Set(choices.map((choice) => choice.id)).size === choices.length,
      { message: "A choice id can only be used once" },
    ),
  retries: z.number().int().min(0).max(3).default(1),
});

/** Version 1 stored the question as `text`; version 2 calls it `message`. */
const menuConfig = new Versioned({
  version: 2,
  schema: MenuV2,
  migrations: migrationChain<{
    text: string;
    choices: Array<{ id: string; label: string }>;
  }>().step({
    fromVersion: 1,
    toVersion: 2,
    description: "Rename text to message",
    migrate: ({ text, choices }) => ({ message: text, choices }),
  }),
});

const menuNodeType = defineFlowNodeType({
  id: "menu",
  label: "Spoken menu",
  description: "Ask a question; each choice has its own output.",
  icon: "ListOrdered",
  category: "ask",
  order: 25,
  config: menuConfig,
  defaultConfig: {
    message: "",
    choices: [{ id: "first", label: "First" }],
    retries: 1,
  },
  ports: [
    {
      source: "list",
      field: "choices",
      port: "choice:{id}",
      label: "Chose {label}",
      kind: "choice",
    },
    { source: "fixed", port: "other", label: "Something else" },
    { source: "fixed", port: "no-answer", label: "No answer" },
  ],
  asksCaller: true,
  textFields: [],
  compiled: z.object({
    message: z.string(),
    choices: z.array(z.object({ id: z.string(), label: z.string() })),
    retries: z.number(),
  }),
  validate: ({ config }) =>
    config.message.includes("TODO")
      ? [{ path: ["message"], message: "Replace the TODO" }]
      : [],
  compile: ({ config, ctx }) => ({
    message: ctx.render({ text: { [ctx.locale]: config.message } }),
    choices: config.choices,
    retries: config.retries,
  }),
  enter: ({ node }) => ({
    kind: "wait",
    maxVisits: node.retries + 1,
    command: {
      type: "gather",
      stepId: node.id,
      prompt: node.message,
      timeoutSeconds: 5,
      maxDigits: 1,
    },
  }),
  onEvent: ({ node, event }) => {
    if (event.type !== "digits") return { kind: "ignore" };
    const choice = node.choices[Number(event.digits) - 1];
    return { kind: "leave", port: choice ? `choice:${choice.id}` : "other" };
  },
  describe: ({ node }) => ({
    kind: "Offers",
    text: `${node.message} (${node.choices.map((choice) => choice.label).join(", ")})`,
  }),
});

function bootRegistry() {
  const registry = createFlowNodeTypeRegistry();
  registerBuiltInFlowNodeTypes({ registry });
  flowNodeTypeExtensionFor({ registry, pluginId: "flowtest" }).register(
    menuNodeType,
  );
  return registry;
}

const nodes = bootRegistry();
const menuNode = (overrides: Record<string, unknown> = {}): FlowNode => ({
  id: "menu",
  type: "flowtest.menu",
  message: "Say a number for {{system.name}}",
  choices: [
    { id: "ack", label: "Acknowledge" },
    { id: "skip", label: "Skip" },
  ],
  retries: 0,
  configVersion: 2,
  ...overrides,
});
const ack: FlowNode = {
  id: "ack",
  type: "voice.action",
  action: "acknowledge",
};
const bye: FlowNode = { id: "bye", type: "voice.hangup" };
const graph = (overrides: Partial<FlowGraph> = {}): FlowGraph => ({
  entryNodeId: "menu",
  nodes: [menuNode(), ack, bye],
  edges: [
    { from: { nodeId: "menu", port: "choice:ack" }, to: "ack" },
    { from: { nodeId: "menu", port: "choice:skip" }, to: "bye" },
    { from: { nodeId: "menu", port: "other" }, to: "bye" },
    { from: { nodeId: "menu", port: "no-answer" }, to: "bye" },
  ],
  ...overrides,
});

function play({
  flow,
  events,
}: {
  flow: Awaited<ReturnType<typeof compileCallFlow>>;
  events: InterpreterEvent[];
}) {
  let state = initialInterpreterState();
  const commands: CallCommand[] = [];
  for (const event of events) {
    const result = interpretCall({ flow, state, event, nodes });
    state = result.state;
    commands.push(...result.commands);
  }
  return { state, commands };
}

describe("a plugin's flow node type, end to end", () => {
  it("is registered under the plugin's qualified id, next to the built-ins", () => {
    expect(nodes.ids()).toContain("flowtest.menu");
    expect(nodes.getEntry("flowtest.menu")?.ownerPluginId).toBe("flowtest");
    expect(nodes.ids().filter((id) => id.startsWith("voice."))).toHaveLength(6);
  });

  it("serves the editor everything it needs to render the type with no code of its own", () => {
    const entry = nodes.getEntry("flowtest.menu")!;
    const info = flowNodeTypeInfoOf({ entry });
    expect(FlowNodeTypeInfoSchema.safeParse(info).success).toBe(true);
    expect(info).toMatchObject({
      id: "flowtest.menu",
      pluginId: "flowtest",
      label: "Spoken menu",
      icon: "ListOrdered",
      category: "ask",
      asksCaller: true,
      idBase: "menu",
      configVersion: 2,
      defaultConfig: { message: "", retries: 1 },
    });
    // The generic inspector is made from this JSON Schema.
    expect(info.configSchema).toMatchObject({
      type: "object",
      required: expect.arrayContaining(["message", "choices"]),
    });
  });

  it("derives the output ports from the node's configuration, on the server and from the served catalog alike", () => {
    const expected = ["choice:ack", "choice:skip", "other", "no-answer"];
    const server = outputPortsOf({
      node: menuNode(),
      catalog: flowNodeCatalogOf({ nodes }),
    });
    expect(server.map((port) => port.port)).toEqual(expected);
    expect(server[0]).toMatchObject({
      label: "Chose Acknowledge",
      kind: "choice",
    });
    // What the browser holds: the DTOs only.
    const served = createFlowNodeCatalog({
      types: nodes.entries().map((entry) => flowNodeTypeInfoOf({ entry })),
    });
    expect(
      outputPortsOf({ node: menuNode(), catalog: served }).map(
        (port) => port.port,
      ),
    ).toEqual(expected);
  });

  it("validates a flow that uses it, and a connection to a port its configuration no longer has", async () => {
    expect((await validateFlowGraph({ graph: graph(), nodes })).valid).toBe(
      true,
    );
    const fewer = graph({
      nodes: [
        menuNode({ choices: [{ id: "ack", label: "Acknowledge" }] }),
        ack,
        bye,
      ],
    });
    const result = await validateFlowGraph({ graph: fewer, nodes });
    expect(
      result.errors.map((issue) => [issue.code, issue.port]),
    ).toContainEqual(["edge-port-invalid", "choice:skip"]);
  });

  it("rejects an invalid configuration with a message that names the step", async () => {
    const bad = graph({
      nodes: [
        menuNode({ message: "", choices: [{ id: "A", label: "x" }] }),
        ack,
        bye,
      ],
    });
    const result = await validateFlowGraph({ graph: bad, nodes });
    expect(result.valid).toBe(false);
    const messages = result.errors
      .filter((issue) => issue.nodeId === "menu")
      .map((issue) => issue.message);
    expect(messages).toContain("Spoken menu: Say what the menu asks.");
    expect(messages).toContain(
      "Spoken menu: A choice id is lowercase letters.",
    );
  });

  it("runs the type's own extra validation", async () => {
    const result = await validateFlowGraph({
      graph: graph({ nodes: [menuNode({ message: "TODO" }), ack, bye] }),
      nodes,
    });
    expect(result.errors.map((issue) => issue.message)).toContain(
      "Spoken menu: Replace the TODO.",
    );
  });

  it("allows a loop through it (it asks the caller and has a retry limit) and requires the acknowledge it records elsewhere", async () => {
    const looping = graph({
      edges: [
        { from: { nodeId: "menu", port: "choice:ack" }, to: "ack" },
        { from: { nodeId: "menu", port: "choice:skip" }, to: "menu" },
        { from: { nodeId: "menu", port: "other" }, to: "menu" },
        { from: { nodeId: "menu", port: "no-answer" }, to: "bye" },
      ],
      nodes: [menuNode({ retries: 2 }), ack, bye],
    });
    expect((await validateFlowGraph({ graph: looping, nodes })).valid).toBe(
      true,
    );
  });

  it("compiles it with the call's variables rendered, and runs its executor to an acknowledgement", async () => {
    const flow = await compileCallFlow({
      flow: { id: "f", graph: graph() },
      locale: "en",
      variables: { "system.name": "Checkout" },
      nodes,
    });
    expect(flow.nodes[0]).toMatchObject({
      type: "flowtest.menu",
      message: "Say a number for Checkout",
      routes: { "choice:ack": "ack" },
    });
    const result = play({
      flow,
      events: [
        { type: "start" },
        { type: "digits", stepId: "menu", digits: "1" },
      ],
    });
    expect(result.commands[0]).toEqual({
      type: "gather",
      stepId: "menu",
      prompt: "Say a number for Checkout",
      timeoutSeconds: 5,
      maxDigits: 1,
    });
    expect(result.state).toMatchObject({
      status: "done",
      outcome: "acknowledge",
    });
  });

  it("follows the other output for a key it has no choice for, and no-answer on a timeout, and ends as a timeout after its retries", async () => {
    const flow = await compileCallFlow({
      flow: { id: "f", graph: graph() },
      locale: "en",
      variables: {},
      nodes,
    });
    expect(
      play({
        flow,
        events: [
          { type: "start" },
          { type: "digits", stepId: "menu", digits: "9" },
        ],
      }).state.outcome,
    ).toBe("hangup");
    const looping = await compileCallFlow({
      flow: {
        id: "f",
        graph: graph({
          nodes: [menuNode({ retries: 1 }), ack],
          edges: [
            { from: { nodeId: "menu", port: "choice:ack" }, to: "ack" },
            { from: { nodeId: "menu", port: "choice:skip" }, to: "ack" },
            { from: { nodeId: "menu", port: "other" }, to: "menu" },
            { from: { nodeId: "menu", port: "no-answer" }, to: "menu" },
          ],
        }),
      },
      locale: "en",
      variables: {},
      nodes,
    });
    const timedOut = play({
      flow: looping,
      events: [
        { type: "start" },
        { type: "timeout", stepId: "menu" },
        { type: "timeout", stepId: "menu" },
      ],
    });
    expect(timedOut.state).toMatchObject({
      status: "done",
      outcome: "timeout",
    });
    expect(
      timedOut.commands.filter((command) => command.type === "gather"),
    ).toHaveLength(2);
  });

  it("previews it with the verb and the outputs it declares", async () => {
    const lines = await previewCallScript({
      flow: { id: "f", graph: graph() },
      locale: "en",
      nodes,
    });
    expect(lines[0]).toMatchObject({
      stepId: "menu",
      kind: "Offers",
      text: "Say a number for Checkout API (Acknowledge, Skip)",
    });
    expect(
      lines[0]?.outputs?.map((output) => [output.port, output.label]),
    ).toEqual([
      ["choice:ack", "Chose Acknowledge"],
      ["choice:skip", "Chose Skip"],
      ["other", "Something else"],
      ["no-answer", "No answer"],
    ]);
  });

  it("migrates a node saved at version 1 forward, and stores the version it is at", async () => {
    const stored = graph({
      nodes: [
        {
          id: "menu",
          type: "flowtest.menu",
          text: "Old question",
          choices: [
            { id: "ack", label: "Ack" },
            { id: "skip", label: "Skip" },
          ],
        },
        ack,
        bye,
      ],
    });
    expect((await validateFlowGraph({ graph: stored, nodes })).valid).toBe(
      true,
    );
    const normalized = await normalizeFlowGraph({ graph: stored, nodes });
    expect(normalized.nodes[0]).toEqual({
      id: "menu",
      type: "flowtest.menu",
      message: "Old question",
      choices: [
        { id: "ack", label: "Ack" },
        { id: "skip", label: "Skip" },
      ],
      retries: 1,
      configVersion: 2,
    });
    // Saved again at version 2, it is read at version 2.
    expect((await validateFlowGraph({ graph: normalized, nodes })).valid).toBe(
      true,
    );
    const flow = await compileCallFlow({
      flow: { id: "f", graph: stored },
      locale: "en",
      variables: {},
      nodes,
    });
    expect(flow.nodes[0]).toMatchObject({ message: "Old question" });
  });

  it("rejects a node saved by a newer version of its type than the installed one", async () => {
    const future = graph({ nodes: [menuNode({ configVersion: 9 }), ack, bye] });
    const result = await validateFlowGraph({ graph: future, nodes });
    expect(result.errors.map((issue) => issue.message).join(" ")).toContain(
      "newer version of its plugin than the installed one",
    );
  });

  it("keeps a flow readable after the plugin leaves: the node is reported, never dropped", async () => {
    const registry = bootRegistry();
    expect(registry.unregisterByOwner({ pluginId: "flowtest" })).toEqual([
      "flowtest.menu",
    ]);
    const result = await validateFlowGraph({ graph: graph(), nodes: registry });
    expect(
      result.errors.find((issue) => issue.code === "unknown-node-type"),
    ).toMatchObject({ nodeId: "menu" });
    expect(
      (await normalizeFlowGraph({ graph: graph(), nodes: registry })).nodes[0],
    ).toEqual(menuNode());
    await expect(
      compileCallFlow({
        flow: { id: "f", graph: graph() },
        locale: "en",
        variables: {},
        nodes: registry,
      }),
    ).rejects.toThrow('type "flowtest.menu", which is not installed');
    // A preview of a draft still renders; the node shows as incomplete.
    const lines = await previewCallScript({
      flow: { id: "f", graph: graph() },
      locale: "en",
      nodes: registry,
    });
    expect(lines[0]).toMatchObject({
      stepId: "menu",
      kind: "Not complete yet",
    });
  });

  it("throws, naming both plugins, when a second plugin contributes the same type", () => {
    const registry = bootRegistry();
    expect(() =>
      flowNodeTypeExtensionFor({ registry, pluginId: "flowtest" }).register(
        menuNodeType,
      ),
    ).toThrow("plugin 'flowtest' registered it twice");
    const other = flowNodeTypeExtensionFor({ registry, pluginId: "intruder" });
    // Same local id, other plugin: a different qualified id, so both live side by side.
    other.register(menuNodeType);
    expect(registry.ids()).toEqual(
      expect.arrayContaining(["flowtest.menu", "intruder.menu"]),
    );
  });

  it("refuses a contribution the editor could not render, attributed to its plugin", () => {
    const registry = createFlowNodeTypeRegistry();
    const extension = flowNodeTypeExtensionFor({
      registry,
      pluginId: "flowtest",
    });
    expect(() => extension.register({ ...menuNodeType, id: "Bad Id" })).toThrow(
      'flow node type id "Bad Id"',
    );
    expect(() => extension.register({ ...menuNodeType, ports: [] })).toThrow(
      "asks the caller but declares no output ports",
    );
  });

  it("the built-in registry is exactly the voice plugin's six types", () => {
    expect(createBuiltInFlowNodeTypeRegistry().ids()).toHaveLength(6);
  });
});

describe("the flow editor's RPCs see a plugin's node type", () => {
  const manager = userPrincipal({
    id: "manager",
    rules: [
      voiceAccess.callFlow.manage.qualifiedId,
      voiceAccess.callFlow.read.qualifiedId,
    ],
  });
  const reader = userPrincipal({
    id: "reader",
    rules: [voiceAccess.callFlow.read.qualifiedId],
  });
  const router = createVoiceRouter({
    flows: {} as never,
    flowNodes: nodes,
    calls: {} as never,
    providers: {} as never,
    providerConfig: {} as never,
    monitor: {} as never,
    recheckProvider: async () => {},
    ttsStatus: async () => ({}) as never,
    speech: {
      status: async () => ({}) as never,
      conversationEngine: () => undefined,
    },
    library: {} as never,
    tts: {} as never,
    pronunciations: {} as never,
    prerender: { flow: async () => {}, forget: async () => {} },
    assistantSettings: {} as never,
    rpcClientAsUser: async () => ({}) as never,
    calleeTimeZone: async () => undefined,
    instanceName: () => "Checkstack",
  });

  it("lists every node type, the plugin's included, as the catalog the editor renders", async () => {
    const result = await callRouter({
      procedure: router.listFlowNodeTypes,
      input: undefined,
      as: reader,
    });
    expect(result.nodeTypes.map((info) => info.id)).toEqual([
      "voice.say",
      "voice.keypress",
      "voice.listen",
      "voice.pause",
      "voice.action",
      "voice.hangup",
      "flowtest.menu",
    ]);
  });

  it("validates and previews a draft with the plugin's node in it", async () => {
    const validation = await callRouter({
      procedure: router.validateFlow,
      input: { graph: graph() },
      as: manager,
    });
    expect(validation.valid).toBe(true);
    const preview = await callRouter({
      procedure: router.previewFlow,
      input: { graph: graph(), locale: "en" },
      as: manager,
    });
    expect(preview.lines[0]).toMatchObject({ stepId: "menu", kind: "Offers" });
  });

  it("keeps validating and previewing for managers only", async () => {
    expect(
      await callRouterError({
        procedure: router.validateFlow,
        input: { graph: graph() },
        as: reader,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
    expect(
      await callRouterError({
        procedure: router.previewFlow,
        input: { graph: graph(), locale: "en" },
        as: reader,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
  });
});
