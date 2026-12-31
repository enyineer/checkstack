import "@checkstack/test-utils-frontend/setup";
import React from "react";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import {
  autoLayout,
  connect,
  replaceNode,
  defaultCallFlowGraph,
  VoiceApi,
  validateCallFlow,
  type FlowGraph,
  type FlowNode,
} from "@checkstack/voice-common";
import {
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { FlowCanvas } from "./FlowCanvas";
import { FlowEditor } from "./FlowEditor";
import {
  FlowEditorContext,
  type FlowEditorContextValue,
} from "./FlowEditorContext";
import { FlowNodeCard } from "./FlowNodeCard";
import { FlowOutline } from "./FlowOutline";
import { IssueSummary } from "./IssueSummary";
import { KeyPicker, uniqueIntentId } from "./builtin-editors";
import { NodeInspector } from "./NodeInspector";
import { FlowNodeTypesContext, type FlowNodeTypes } from "./node-types";
import { testNodeTypes } from "./test-support";
import { issuesByNode, type PendingConnection } from "./flow-editor.logic";
import type { FlowNodeTypeInfo } from "@checkstack/voice-common";

afterEach(cleanup);

const nodeTypes = testNodeTypes();
const { catalog } = nodeTypes;

/** Render with the node types the editor reads (the built-in ones, as the backend serves them). */
const renderWith = (ui: React.ReactElement) =>
  render(
    <FlowNodeTypesContext.Provider value={nodeTypes}>
      {ui}
    </FlowNodeTypesContext.Provider>,
  );

/** Type into a field the way a person does: focus first, then change, then key up. */
function type(element: HTMLElement, value: string) {
  act(() => {
    element.focus();
    fireEvent.focusIn(element);
  });
  fireEvent.change(element, { target: { value } });
  fireEvent.keyUp(element);
}

const flow = (): FlowGraph =>
  autoLayout({ graph: defaultCallFlowGraph(), catalog });

function cardProps({ id }: { id: string }) {
  return {
    id,
    type: "flow" as const,
    data: { nodeId: id },
    selected: false,
    dragging: false,
    draggable: true,
    selectable: true,
    deletable: true,
    isConnectable: true,
    zIndex: 0,
    positionAbsoluteX: 0,
    positionAbsoluteY: 0,
  };
}

function renderCard({
  graph = flow(),
  id,
  pending,
  readOnly = false,
  onTapPort = () => {},
  onTapNode = () => {},
}: {
  graph?: FlowGraph;
  id: string;
  pending?: PendingConnection;
  readOnly?: boolean;
  onTapPort?: FlowEditorContextValue["onTapPort"];
  onTapNode?: FlowEditorContextValue["onTapNode"];
}) {
  const { errors } = validateCallFlow({ graph, catalog });
  const value: FlowEditorContextValue = {
    graph,
    locale: "en",
    issues: issuesByNode({ issues: errors }),
    pending,
    readOnly,
    onTapPort,
    onTapNode,
  };
  return renderWith(
    <FlowEditorContext.Provider value={value}>
      <ReactFlowProvider>
        <FlowNodeCard {...cardProps({ id })} />
      </ReactFlowProvider>
    </FlowEditorContext.Provider>,
  );
}

describe("FlowNodeCard", () => {
  it("shows the node, its prompt and one labeled row per output with where it goes", () => {
    const view = renderCard({ id: "alert" });
    expect(view.getByTestId("flow-node-alert")).toBeTruthy();
    expect(view.getByText(/Checkstack alert:/)).toBeTruthy();
    expect(view.getByText("Start")).toBeTruthy();
    const press1 = view.getByRole("button", {
      name: /Press 1 of Ask for a key: goes to Acknowledge/,
    });
    expect(press1.getAttribute("aria-pressed")).toBe("false");
    expect(
      view.getByRole("button", {
        name: /No answer of Ask for a key: goes to Hang up/,
      }),
    ).toBeTruthy();
    expect(
      view.getByRole("button", { name: /Other key of Ask for a key/ }),
    ).toBeTruthy();
  });

  it("an output row keeps its label on one line and truncates a long target, which stays readable in the tooltip", () => {
    const graph = flow();
    const view = renderCard({ graph, id: "alert" });
    const row = view.getByTestId("port-alert-1");
    const [label, target] = [...row.querySelectorAll("span")];
    expect(label!.className).toContain("shrink-0");
    expect(label!.className).toContain("whitespace-nowrap");
    expect(target!.className).toContain("truncate");
    expect(target!.getAttribute("title")).toBe("Acknowledge");
  });

  it("a card is opaque, so the canvas never shows through its text", () => {
    const view = renderCard({ id: "alert" });
    expect(view.getByTestId("flow-node-alert").className).toContain("bg-card");
  });

  it("selecting an output reports it (tap or Enter), and the selected output is pressed", () => {
    const taps: Array<{ nodeId: string; port: string }> = [];
    const view = renderCard({
      id: "alert",
      onTapPort: (args) => taps.push(args),
    });
    fireEvent.click(
      view.getByRole("button", { name: /Press 2 of Ask for a key/ }),
    );
    expect(taps).toEqual([{ nodeId: "alert", port: "2" }]);
    cleanup();
    const pressed = renderCard({
      id: "alert",
      pending: { nodeId: "alert", port: "2" },
    });
    expect(
      pressed
        .getByRole("button", { name: /Press 2 of Ask for a key/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("offers Connect here on every node while an output is selected, and reports the target", () => {
    const targets: string[] = [];
    const idle = renderCard({ id: "escalate" });
    expect(idle.queryByRole("button", { name: /Connect here/ })).toBeNull();
    cleanup();
    const view = renderCard({
      id: "escalate",
      pending: { nodeId: "alert", port: "9" },
      onTapNode: ({ nodeId }) => targets.push(nodeId),
    });
    fireEvent.click(
      view.getByRole("button", {
        name: /Connect here: go to Escalate next/,
      }),
    );
    expect(targets).toEqual(["escalate"]);
  });

  it("marks a problem on the node and on the exact output", () => {
    const graph = flow();
    const broken: FlowGraph = {
      ...graph,
      edges: graph.edges.filter((edge) => edge.from.port !== "9"),
    };
    const view = renderCard({ graph: broken, id: "alert" });
    expect(view.getByTestId("flow-node-issues-alert").textContent).toContain(
      "1",
    );
    expect(view.getByTestId("flow-node-alert").className).toContain(
      "border-destructive",
    );
    expect(
      view.getByRole("button", {
        name: /Press 9 of Ask for a key: no next step/,
      }).className,
    ).toContain("text-destructive");
    expect(view.getByRole("group", { name: /1 problem/ })).toBeTruthy();
  });

  it("is read-only in the overview: plain rows, no buttons to connect", () => {
    const view = renderCard({ id: "alert", readOnly: true });
    expect(view.queryByRole("button")).toBeNull();
    expect(view.getByText("Press 1")).toBeTruthy();
  });

  it("offers a handle per output and an input, each named", () => {
    const view = renderCard({ id: "alert" });
    expect(view.getByLabelText("Input of Ask for a key")).toBeTruthy();
    expect(
      view.getByLabelText("Drag from Press 1 of Ask for a key to a step"),
    ).toBeTruthy();
    // An outcome card ends the call: an input and no outputs.
    const ack = renderCard({ id: "acknowledge" });
    expect(ack.getByLabelText("Input of Acknowledge")).toBeTruthy();
    expect(ack.queryByLabelText(/Drag from .* of Acknowledge/)).toBeNull();
  });
});

// Regression (fin/10): "Acknowle..." in every select of the phone outline.
describe("destinations on a narrow screen", () => {
  it("puts the select under its key and shows the chosen step in full", () => {
    const graph = flow();
    const view = renderWith(
      <FlowOutline
        graph={graph}
        locale="en"
        issues={new Map()}
        onEdit={() => {}}
        onChoose={() => {}}
        onAdd={() => {}}
      />,
    );
    const row = view.container.querySelector("[data-testid^='output-']")!;
    expect(row.className).toContain("grid-cols-[minmax(0,1fr)]");
    expect(row.querySelector("[role='combobox']")!.className).toContain("line-clamp-none");
  });
});

describe("FlowOutline (phone)", () => {
  const baseProps = {
    graph: flow(),
    locale: "en",
    issues: new Map(),
    onEdit: () => {},
    onChoose: () => {},
    onAdd: () => {},
  };

  it("lists a card per node in flow order, entry first, and a picker per output", () => {
    const view = renderWith(<FlowOutline {...baseProps} />);
    const cards = view
      .getAllByTestId(/^outline-node-/)
      .map((card) => card.getAttribute("data-testid"));
    expect(cards).toEqual([
      "outline-node-alert",
      "outline-node-acknowledge",
      "outline-node-escalate",
      "outline-node-hangup",
    ]);
    expect(
      view.getByLabelText("Press 1 of Ask for a key: what happens next"),
    ).toBeTruthy();
    expect(
      view.getByLabelText("No answer of Ask for a key: what happens next"),
    ).toBeTruthy();
    expect(
      view.getByLabelText("No answer of Ask for a key: what happens next")
        .textContent,
    ).toContain("Hang up");
    // The picker shows where the output goes now.
    expect(
      view.getByLabelText("Press 1 of Ask for a key: what happens next")
        .textContent,
    ).toContain("Acknowledge");
  });

  it("opens a node for editing", () => {
    const edited: string[] = [];
    const view = renderWith(
      <FlowOutline
        {...baseProps}
        onEdit={({ nodeId }) => edited.push(nodeId)}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Edit Escalate" }));
    expect(edited).toEqual(["escalate"]);
  });

  it("marks a node with problems and shows the message of an output next to it", () => {
    const graph = flow();
    const broken: FlowGraph = {
      ...graph,
      edges: graph.edges.filter((edge) => edge.from.port !== "9"),
    };
    const issues = issuesByNode({
      issues: validateCallFlow({ graph: broken, catalog }).errors,
    });
    const view = renderWith(
      <FlowOutline {...baseProps} graph={broken} issues={issues} />,
    );
    expect(view.getByTestId("outline-node-alert").className).toContain(
      "border-destructive",
    );
    expect(
      view.getByText(/"Press 9" of Ask for a key has no next step/),
    ).toBeTruthy();
    expect(
      view.getByLabelText("Press 9 of Ask for a key: what happens next")
        .textContent,
    ).toContain("No next step");
  });

  it("needs no drag: nothing on the phone outline is draggable", () => {
    const view = renderWith(<FlowOutline {...baseProps} />);
    expect(view.container.querySelector("[draggable='true']")).toBeNull();
    expect(view.container.querySelector(".react-flow")).toBeNull();
  });
});

describe("IssueSummary", () => {
  it("focuses the node of a problem and says when there is none", () => {
    const focused: string[] = [];
    const issues = [
      {
        severity: "error" as const,
        code: "unreachable-node" as const,
        nodeId: "x",
        message: "The call never gets to Say",
      },
      {
        severity: "error" as const,
        code: "no-acknowledge" as const,
        message: "The person called can never acknowledge",
      },
    ];
    const view = renderWith(
      <IssueSummary
        issues={issues}
        onFocusNode={({ nodeId }) => focused.push(nodeId)}
      />,
    );
    fireEvent.click(
      view.getByRole("button", { name: "The call never gets to Say" }),
    );
    expect(focused).toEqual(["x"]);
    expect(
      view.getByText("The person called can never acknowledge").closest("button"),
    ).toBeNull();
    cleanup();
    expect(
      renderWith(<IssueSummary issues={[]} onFocusNode={() => {}} />).getByText(
        "No problems found.",
      ),
    ).toBeTruthy();
  });
});

describe("KeyPicker", () => {
  it("adds keys in dial-pad order, removes a key, and keeps the minimum", () => {
    const changes: string[][] = [];
    const view = renderWith(
      <KeyPicker
        keys={["1", "9"]}
        min={1}
        onChange={(keys) => changes.push(keys)}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Key 2" }));
    expect(changes[0]).toEqual(["1", "2", "9"]);
    fireEvent.click(view.getByRole("button", { name: "Key 9" }));
    expect(changes[1]).toEqual(["1"]);
    cleanup();
    const single = renderWith(
      <KeyPicker keys={["1"]} min={1} onChange={() => {}} />,
    );
    expect(
      (single.getByRole("button", { name: "Key 1" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("NodeInspector", () => {
  const graph = flow();
  const props = (node: FlowNode) => ({
    node,
    graph,
    locale: "en",
    issues: [],
    isEntry: graph.entryNodeId === node.id,
    onChange: () => {},
    onSetEntry: () => {},
    onDelete: () => {},
    onChoose: () => {},
  });

  it("edits the prompt and the retry limit of a keypress node, with the outputs listed below", () => {
    const changes: FlowNode[] = [];
    const node = graph.nodes[0]!;
    const view = renderWith(
      <NodeInspector
        {...props(node)}
        onChange={(next) => changes.push(next)}
      />,
    );
    const prompt = view.getByLabelText(/Prompt/);
    type(prompt, "New prompt");
    expect(changes[0]).toMatchObject({ prompt: { en: "New prompt" } });
    expect(
      view.getByLabelText("Press 9 of Ask for a key: what happens next"),
    ).toBeTruthy();
    expect(view.getByText("The call starts here")).toBeTruthy();
    expect(
      view.queryByRole("button", { name: "Make this the first step" }),
    ).toBeNull();
  });

  it("deletes a step and makes another step the first, from the end of the panel", () => {
    const calls: string[] = [];
    const node = graph.nodes[2]!;
    const view = render(
      <FlowNodeTypesContext.Provider value={nodeTypes}>
        <NodeInspector
          {...props(node)}
          onDelete={() => calls.push("delete")}
          onSetEntry={() => calls.push("entry")}
        />
      </FlowNodeTypesContext.Provider>,
    );
    fireEvent.click(view.getByRole("button", { name: "Delete Escalate" }));
    fireEvent.click(
      view.getByRole("button", { name: "Make this the first step" }),
    );
    expect(calls).toEqual(["delete", "entry"]);
  });

  it("never offers the id of a step, whatever its type (GH-27)", async () => {
    for (const node of graph.nodes) {
      const view = renderWith(<NodeInspector {...props(node)} />);
      expect(view.queryByLabelText(/Step name/)).toBeNull();
      const values = [...view.container.querySelectorAll("input, textarea")].map(
        (field) => (field as HTMLInputElement).value,
      );
      expect(values).not.toContain(node.id);
      cleanup();
    }
  });

  it("shows the problems of the node itself, and adds a spoken answer to a listen node", async () => {
    const listen: FlowNode = {
      id: "hear",
      type: "voice.listen",
      prompt: { en: "Say it" },
      timeoutSeconds: 5,
      maxSeconds: 5,
      mode: "keywords",
      keys: [],
      intents: [{ id: "yes", label: "Yes", phrases: { en: ["yes"] } }],
      maxRetries: 0,
    };
    const changes: FlowNode[] = [];
    const view = await renderPlugin({
      ui: (
        <FlowNodeTypesContext.Provider value={nodeTypes}>
          <NodeInspector
            {...props(listen)}
            issues={[
              {
                severity: "error",
                code: "unreachable-node",
                nodeId: "hear",
                message: "The call never gets to Listen",
              },
            ]}
            onChange={(next) => changes.push(next)}
          />
        </FlowNodeTypesContext.Provider>
      ),
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(VoiceApi, {
          getVoiceStatus: async () =>
            ({
              tts: { available: true },
              activeProviderId: null,
              hasPhoneNumber: false,
              speech: {
                recognition: { available: true },
                assistant: { available: true },
              },
            }) as never,
        }),
      ],
    });
    expect(view.getByText("The call never gets to Listen")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Add spoken answer" }));
    const next = changes[0];
    expect(
      (next?.intents as Array<{ id: string }>).map((intent) => intent.id),
    ).toEqual(["yes", "answer"]);
  });

  it("makes unique spoken answer ids", () => {
    const intents = [{ id: "answer", label: "A", phrases: {} }];
    expect(uniqueIntentId({ intents, base: "answer" })).toBe("answer-2");
    expect(uniqueIntentId({ intents: [], base: "Call me back!" })).toBe(
      "call-me-back",
    );
  });
});

describe("FlowEditor", () => {
  function Harness({
    initial,
    onGraph,
    types = nodeTypes,
  }: {
    initial: FlowGraph;
    onGraph?: (graph: FlowGraph) => void;
    types?: FlowNodeTypes;
  }) {
    const [graph, setGraph] = React.useState(initial);
    const issues = validateCallFlow({ graph, catalog }).errors;
    return (
      <>
        <FlowEditor
          graph={graph}
          onChange={(next) => {
            setGraph(next);
            onGraph?.(next);
          }}
          locale="en"
          nodeTypes={types}
          issues={issues}
        />
        <pre data-testid="edges">
          {JSON.stringify(
            graph.edges.map((e) => `${e.from.nodeId}#${e.from.port}>${e.to}`),
          )}
        </pre>
      </>
    );
  }
  function SubmitHarness({
    initial,
    submitAttempted,
  }: {
    initial: FlowGraph;
    submitAttempted: boolean;
  }) {
    const [graph, setGraph] = React.useState(initial);
    return (
      <FlowEditor
        graph={graph}
        onChange={setGraph}
        locale="en"
        nodeTypes={nodeTypes}
        issues={validateCallFlow({ graph, catalog }).errors}
        submitAttempted={submitAttempted}
      />
    );
  }
  /** React Flow keeps a node hidden until it is measured, which never happens without layout; a hidden element has no accessible name, so find its parts by test id or label. */
  const port = (view: ReturnType<typeof render>, id: string) =>
    view.getByTestId(`port-${id}`);
  const edgesOf = (view: ReturnType<typeof render>) =>
    JSON.parse(view.getByTestId("edges").textContent ?? "[]") as string[];

  async function renderEditor({
    graph = flow(),
    phone = false,
    types,
    onGraph,
  }: {
    graph?: FlowGraph;
    phone?: boolean;
    types?: FlowNodeTypes;
    onGraph?: (graph: FlowGraph) => void;
  } = {}) {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: phone && query.includes("max-width: 767px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    })) as typeof globalThis.matchMedia;
    try {
      return await renderPlugin({
        ui: (
          <Harness
            initial={graph}
            {...(types ? { types } : {})}
            {...(onGraph ? { onGraph } : {})}
          />
        ),
        as: userPersona({ rules: [] }),
        apis: [
          mockApi(VoiceApi, {
            getVoiceStatus: async () =>
              ({
                tts: { available: true },
                activeProviderId: null,
                hasPhoneNumber: false,
                speech: {
                  recognition: { available: true },
                  assistant: { available: true },
                },
              }) as never,
          }),
        ],
      });
    } finally {
      globalThis.matchMedia = original;
    }
  }

  it("on a tablet or desktop shows the canvas with an inspector for the first node", async () => {
    const view = await renderEditor();
    expect(view.getByTestId("flow-editor").getAttribute("data-layout")).toBe(
      "canvas",
    );
    expect(view.getByTestId("flow-canvas")).toBeTruthy();
    expect(view.getByTestId("flow-node-alert")).toBeTruthy();
    expect(view.getByTestId("node-inspector")).toBeTruthy();
    expect(
      view.getByRole("button", { name: "Add step: Ask for a key" }),
    ).toBeTruthy();
    expect(view.getByRole("button", { name: "Tidy up" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Fit view" })).toBeTruthy();
    expect(view.getByText("No problems found.")).toBeTruthy();
  });

  it("each tool of the canvas has its own icon and name, and Fit view is there once (GH-83)", async () => {
    const view = await renderEditor();
    const icons = ["Tidy up", "Fit view"].map((name) => {
      const button = view.getByRole("button", { name });
      expect(button.getAttribute("title")).toBe(name);
      return button.querySelector("svg")!.innerHTML;
    });
    expect(new Set(icons).size).toBe(2);
    expect(view.getAllByRole("button", { name: /fit view/i })).toHaveLength(1);
    expect(view.container.querySelector(".react-flow__controls-fitview")).toBeNull();
  });

  it("shows no template syntax outside the text fields (GH-26)", async () => {
    const start = flow();
    const graph: FlowGraph = {
      ...start,
      nodes: [
        ...start.nodes,
        ...["{{problem.title}} is open.", "{{system.name}} is down."].map(
          (text, index): FlowNode => ({
            id: `s${index}`,
            type: "voice.say",
            source: "fixed",
            text: { en: text },
            position: { x: 900, y: 300 * index },
          }),
        ),
      ],
    };
    for (const phone of [false, true]) {
      const view = await renderEditor({ graph, phone });
      const fields = new Set(view.container.querySelectorAll("textarea"));
      for (const field of fields) field.textContent = "";
      expect(view.container.textContent).toContain("[problem title]");
      expect(view.container.innerHTML).not.toContain("{{");
      cleanup();
    }
  });

  it("opening and leaving steps changes nothing in the flow (GH-27)", async () => {
    const seen: FlowGraph[] = [];
    const view = await renderEditor({ onGraph: (next) => seen.push(next) });
    for (const name of ["acknowledge", "escalate", "hangup", "alert"])
      fireEvent.click(view.getByTestId(`flow-node-${name}`));
    cleanup();
    const phone = await renderEditor({
      phone: true,
      onGraph: (next) => seen.push(next),
    });
    for (const name of ["Ask for a key", "Acknowledge", "Escalate"]) {
      fireEvent.click(phone.getByRole("button", { name: `Edit ${name}` }));
      const sheet = await phone.findByTestId("node-sheet");
      for (const field of sheet.querySelectorAll("input, textarea")) {
        fireEvent.focus(field);
        fireEvent.blur(field);
      }
      fireEvent.click(phone.getByRole("button", { name: "Close" }));
    }
    expect(seen).toEqual([]);
  });

  it("a step that was just added shows its problems only after a change, not at once (GH-28)", async () => {
    const view = await renderEditor();
    fireEvent.click(view.getByRole("button", { name: "Add step: Say" }));
    const inspector = () => view.getByTestId("node-inspector");
    expect(inspector().querySelectorAll('[role="alert"]')).toHaveLength(0);
    // The card and the list of problems still count them.
    expect(view.getByTestId("flow-node-issues-say")).toBeTruthy();
    type(view.getByLabelText(/^Text/), "Hello");
    expect(inspector().textContent).toContain("has no next step");
  });

  it("pressing Create shows the problems of a new step too", async () => {
    const graph = flow();
    const ui = (submitAttempted: boolean) => (
      <FlowNodeTypesContext.Provider value={nodeTypes}>
        <SubmitHarness initial={graph} submitAttempted={submitAttempted} />
      </FlowNodeTypesContext.Provider>
    );
    const view = render(ui(false));
    fireEvent.click(view.getByRole("button", { name: "Add step: Pause" }));
    const alerts = () =>
      view.getByTestId("node-inspector").querySelectorAll('[role="alert"]');
    expect(alerts()).toHaveLength(0);
    view.rerender(ui(true));
    expect(alerts().length).toBeGreaterThan(0);
  });

  it("the sheet of a phone never starts on a button, and deleting is its last action (LATE-20)", async () => {
    const view = await renderEditor({ phone: true });
    for (const name of ["Ask for a key", "Acknowledge", "Hang up"]) {
      fireEvent.click(view.getByRole("button", { name: `Edit ${name}` }));
      const sheet = await view.findByTestId("node-sheet");
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      // A field, or the sheet itself. Never an action.
      const start = document.activeElement!;
      expect(sheet.contains(start)).toBe(true);
      expect(
        start.tagName !== "BUTTON" || start.getAttribute("role") === "combobox",
      ).toBe(true);
      const buttons = [
        ...sheet.querySelectorAll('[data-testid="node-inspector"] button'),
      ];
      expect(buttons.at(-1)?.getAttribute("aria-label")).toBe(`Delete ${name}`);
      fireEvent.click(view.getByRole("button", { name: "Close" }));
    }
  });

  it("connects by tap: select an output, then Connect here on the target node", async () => {
    const view = await renderEditor();
    fireEvent.click(port(view, "alert-9"));
    expect(
      view.getByText(/Choose what happens after "Press 9" of Ask for a key/),
    ).toBeTruthy();
    fireEvent.click(
      view.getByLabelText("Connect here: go to Escalate next"),
    );
    expect(edgesOf(view)).toContain("alert#9>escalate");
    expect(view.queryByText(/Choose what happens/)).toBeNull();
  });

  it("Tidy up re-arranges the cards and Undo tidy up brings the old layout back", async () => {
    const scrambled: FlowGraph = {
      ...flow(),
      nodes: flow().nodes.map((node, index) => ({
        ...node,
        position: { x: 9 * index, y: 5 * index },
      })),
    };
    const seen: FlowGraph[] = [];
    const view = await renderEditor({
      graph: scrambled,
      onGraph: (next) => seen.push(next),
    });
    expect(view.queryByRole("button", { name: "Undo tidy up" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Tidy up" }));
    const tidied = seen.at(-1)!;
    expect(tidied.nodes.map((node) => node.position)).not.toEqual(
      scrambled.nodes.map((node) => node.position),
    );
    expect(tidied.nodes.find((node) => node.id === "alert")!.position!.x).toBe(
      0,
    );
    fireEvent.click(view.getByRole("button", { name: "Undo tidy up" }));
    expect(seen.at(-1)!.nodes.map((node) => node.position)).toEqual(
      scrambled.nodes.map((node) => node.position),
    );
    expect(view.queryByRole("button", { name: "Undo tidy up" })).toBeNull();
  });

  it("the input of a card is one port at the header, apart from the output rows", async () => {
    const view = await renderEditor();
    const card = view.getByTestId("flow-node-acknowledge");
    const input = card.querySelector<HTMLElement>(".react-flow__handle.target");
    expect(input).toBeTruthy();
    expect(input!.style.top).toBe("22px");
    expect(card.querySelectorAll(".react-flow__handle.target")).toHaveLength(1);
  });

  it("selecting the same output again, or Escape, cancels", async () => {
    const view = await renderEditor();
    const press9 = () => port(view, "alert-9");
    fireEvent.click(press9());
    expect(press9().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(press9());
    expect(press9().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(press9());
    fireEvent.keyDown(view.getByTestId("flow-editor"), { key: "Escape" });
    expect(press9().getAttribute("aria-pressed")).toBe("false");
  });

  it("Add a hang up step connects the selected output to a new Hang up node", async () => {
    const view = await renderEditor();
    fireEvent.click(port(view, "alert-9"));
    fireEvent.click(view.getByRole("button", { name: "Add a hang up step" }));
    expect(edgesOf(view).find((edge) => edge.startsWith("alert#9"))).toBe(
      "alert#9>bye",
    );
    expect(view.getByTestId("flow-node-bye")).toBeTruthy();
    expect(view.getByText("No problems found.")).toBeTruthy();
  });

  it("adding a node while an output is selected connects it", async () => {
    const view = await renderEditor();
    fireEvent.click(port(view, "alert-9"));
    fireEvent.click(view.getByRole("button", { name: "Add step: Say" }));
    expect(edgesOf(view).find((edge) => edge.startsWith("alert#9"))).toBe(
      "alert#9>say",
    );
  });

  it("shows a problem on the node, lists it, and blocks nothing by itself (the page blocks Save)", async () => {
    const graph = flow();
    const broken: FlowGraph = {
      ...graph,
      edges: graph.edges.filter((edge) => edge.from.port !== "9"),
    };
    const view = await renderEditor({ graph: broken });
    expect(view.getByTestId("flow-node-issues-alert")).toBeTruthy();
    const list = view.getByRole("list", { name: "Problems in this flow" });
    expect(list.textContent).toContain('"Press 9" of Ask for a key has no next step');
  });

  it("deleting the selected node removes its connections", async () => {
    const view = await renderEditor();
    fireEvent.click(view.getByTestId("flow-node-escalate"));
    fireEvent.click(
      await view.findByRole("button", { name: "Delete Escalate" }),
    );
    expect(edgesOf(view).some((edge) => edge.endsWith(">escalate"))).toBe(
      false,
    );
    // The output that led there is now unconnected: the problem is listed.
    expect(
      view.getByRole("list", { name: "Problems in this flow" }).textContent,
    ).toContain("has no next step");
  });

  it("on a phone shows the outline with no canvas, edits a node in a bottom sheet and has an overview toggle", async () => {
    const view = await renderEditor({ phone: true });
    expect(view.getByTestId("flow-editor").getAttribute("data-layout")).toBe(
      "phone",
    );
    expect(view.queryByTestId("flow-canvas")).toBeNull();
    expect(view.getByRole("list", { name: "Call flow outline" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Edit Escalate" }));
    const sheet = await view.findByTestId("node-sheet");
    expect(sheet.textContent).toContain("Edit Escalate");
    expect(sheet.querySelector("[data-testid='node-inspector']")).toBeTruthy();
    // Close the sheet, then look at the read-only overview.
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    fireEvent.click(view.getByRole("radio", { name: "Overview" }));
    expect(view.getByTestId("flow-canvas")).toBeTruthy();
    expect(view.queryByTestId("port-alert-1")).toBeNull();
    expect(view.getByText(/Pinch to zoom/)).toBeTruthy();
  });
});

/**
 * A node type the flow editor has never heard of, as the backend serves it
 * (`listFlowNodeTypes`): a plugin's spoken menu. Nothing in the editor names it;
 * the tests below prove it renders from this data alone.
 */
const menuType: FlowNodeTypeInfo = {
  id: "flowtest.menu",
  pluginId: "flowtest",
  label: "Spoken menu",
  description: "Ask a question; each choice has its own output.",
  icon: "ListOrdered",
  category: "ask",
  order: 25,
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
  idBase: "menu",
  configVersion: 1,
  defaultConfig: {
    message: "",
    choices: [
      { id: "first", label: "First" },
      { id: "second", label: "Second" },
    ],
  },
  variants: [],
  configSchema: {
    type: "object",
    properties: {
      message: {
        type: "string",
        title: "Question",
        description: "What the menu asks.",
      },
      retries: {
        type: "integer",
        title: "Retries",
        minimum: 0,
        maximum: 3,
        default: 1,
      },
    },
    required: ["message"],
  },
};

describe("a plugin's node type, rendered generically", () => {
  const types = testNodeTypes({ extra: [menuType] });

  function Editor({
    graph: initial,
    onGraph,
    nodeTypes: given = types,
  }: {
    graph: FlowGraph;
    onGraph?: (graph: FlowGraph) => void;
    nodeTypes?: FlowNodeTypes;
  }) {
    const [graph, setGraph] = React.useState(initial);
    return (
      <FlowEditor
        graph={graph}
        onChange={(next) => {
          setGraph(next);
          onGraph?.(next);
        }}
        locale="en"
        nodeTypes={given}
        issues={validateCallFlow({ graph, catalog: given.catalog }).errors}
      />
    );
  }
  const mount = ({
    graph = flow(),
    ...props
  }: {
    graph?: FlowGraph;
    onGraph?: (graph: FlowGraph) => void;
    nodeTypes?: FlowNodeTypes;
  } = {}) =>
    renderPlugin({
      ui: <Editor graph={graph} {...props} />,
      as: userPersona({ rules: [] }),
    });

  const menuGraph = (): FlowGraph => ({
    ...flow(),
    nodes: [
      ...flow().nodes,
      {
        id: "menu",
        type: "flowtest.menu",
        message: "Say a number",
        choices: [
          { id: "first", label: "First" },
          { id: "second", label: "Second" },
        ],
        position: { x: 600, y: 0 },
      },
    ],
  });

  it("offers it in the palette beside the built-in types, with its label and description", async () => {
    const view = await mount();
    const button = view.getByRole("button", { name: "Add step: Spoken menu" });
    expect(button.getAttribute("title")).toBe(
      "Ask a question; each choice has its own output.",
    );
    // Registry order: the built-in "Ask for a key" (20) comes before the plugin's menu (25), "Listen" (30) after.
    const labels = view
      .getAllByRole("button", { name: /^Add step:/ })
      .map((candidate) => candidate.getAttribute("aria-label"));
    expect(labels.indexOf("Add step: Spoken menu")).toBeGreaterThan(
      labels.indexOf("Add step: Ask for a key"),
    );
    expect(labels.indexOf("Add step: Spoken menu")).toBeLessThan(
      labels.indexOf("Add step: Listen"),
    );
  });

  it("adds a node of the type from the defaults it declares, and shows one output per port it derives from the node's configuration", async () => {
    const changes: FlowGraph[] = [];
    const view = await mount({ onGraph: (graph) => changes.push(graph) });
    fireEvent.click(
      view.getByRole("button", { name: "Add step: Spoken menu" }),
    );
    const added = changes
      .at(-1)!
      .nodes.find((node) => node.type === "flowtest.menu")!;
    expect(added).toMatchObject({
      id: "menu",
      message: "",
      choices: [{ id: "first" }, { id: "second" }],
    });
    expect(view.getByTestId("flow-node-menu")).toBeTruthy();
    // The card lists the ports the type declared: one per choice, then the fixed ones.
    for (const name of [
      "Chose First",
      "Chose Second",
      "Something else",
      "No answer",
    ]) {
      expect(view.getByTestId("flow-node-menu").textContent).toContain(name);
    }
    expect(view.getByTestId("port-menu-choice:first")).toBeTruthy();
    expect(view.getByTestId("port-menu-other")).toBeTruthy();
  });

  it("edits it with the generic form made from its JSON Schema, and rewires when the configuration changes its ports", async () => {
    const changes: FlowGraph[] = [];
    const view = await mount({
      graph: menuGraph(),
      onGraph: (graph) => changes.push(graph),
    });
    fireEvent.click(view.getByTestId("flow-node-menu"));
    const inspector = await view.findByTestId("node-inspector");
    const question = view.getByLabelText(/Question/) as HTMLInputElement;
    expect(question.value).toBe("Say a number");
    type(question, "Pick one");
    const edited = changes.at(-1)!.nodes.find((node) => node.id === "menu")!;
    expect(edited).toMatchObject({
      type: "flowtest.menu",
      message: "Pick one",
      position: { x: 600, y: 0 },
    });
    // The inspector names the type and lists where each derived output goes.
    expect(inspector.textContent).toContain("Spoken menu");
    expect(
      view.getByLabelText("Chose First of Spoken menu: what happens next"),
    ).toBeTruthy();
    expect(
      view.getByLabelText("Something else of Spoken menu: what happens next"),
    ).toBeTruthy();
  });

  it("lets the plugin's own editor take over when it contributes one", async () => {
    const changes: FlowGraph[] = [];
    const custom = testNodeTypes({
      extra: [menuType],
      editors: [
        {
          nodeTypeId: "flowtest.menu",
          component: ({ node, onChange }) => (
            <button
              type="button"
              onClick={() =>
                onChange({ ...node, message: "From the plugin's editor" })
              }
            >
              Plugin editor
            </button>
          ),
          summary: ({ node }) => `Menu: ${String(node.message)}`,
        },
      ],
    });
    const view = await mount({
      graph: menuGraph(),
      nodeTypes: custom,
      onGraph: (graph) => changes.push(graph),
    });
    expect(view.getByTestId("flow-node-menu").textContent).toContain(
      "Menu: Say a number",
    );
    fireEvent.click(view.getByTestId("flow-node-menu"));
    await view.findByTestId("node-inspector");
    expect(view.queryByLabelText(/Question/)).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Plugin editor" }));
    expect(
      changes.at(-1)!.nodes.find((node) => node.id === "menu"),
    ).toMatchObject({ message: "From the plugin's editor" });
  });

  it("says so, and keeps the node, when the plugin that provides its type is gone", async () => {
    const view = await mount({
      graph: menuGraph(),
      nodeTypes: testNodeTypes(),
    });
    fireEvent.click(view.getByTestId("flow-node-menu"));
    await view.findByTestId("node-inspector");
    expect(
      view.getAllByText(/The plugin of this step is not installed/)[0],
    ).toBeTruthy();
    expect(
      view.getByRole("list", { name: "Problems in this flow" }).textContent,
    ).toContain("The plugin of this step is not installed");
    expect(view.getByRole("button", { name: /^Delete / })).toBeTruthy();
  });

  it("is available on the phone outline too: the add picker, the outputs and the sheet", async () => {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    })) as typeof globalThis.matchMedia;
    try {
      const view = await mount({ graph: menuGraph() });
      expect(
        view.getByLabelText("Chose Second of Spoken menu: what happens next"),
      ).toBeTruthy();
      expect(
        view.getByLabelText("No answer of Spoken menu: what happens next"),
      ).toBeTruthy();
      fireEvent.click(view.getByRole("button", { name: "Edit Spoken menu" }));
      const sheet = await view.findByTestId("node-sheet");
      expect(
        sheet.querySelector("[data-testid='node-inspector']"),
      ).toBeTruthy();
    } finally {
      globalThis.matchMedia = original;
    }
  });
});

describe("FlowCanvas outputs follow the configured keys", () => {
  function renderCanvas(graph: FlowGraph) {
    const { errors } = validateCallFlow({ graph, catalog });
    const value: FlowEditorContextValue = {
      graph,
      locale: "en",
      issues: issuesByNode({ issues: errors }),
      pending: undefined,
      readOnly: false,
      onTapPort: () => {},
      onTapNode: () => {},
    };
    const ui = (next: FlowGraph) => (
      <FlowNodeTypesContext.Provider value={nodeTypes}>
        <FlowEditorContext.Provider value={{ ...value, graph: next }}>
          <ReactFlowProvider>
            <FlowCanvas
              graph={next}
              pending={undefined}
              onGraphChange={() => {}}
              onSelect={() => {}}
              onCancelPending={() => {}}
              onAddHangup={() => {}}
              onTapNode={() => {}}
            />
          </ReactFlowProvider>
        </FlowEditorContext.Provider>
      </FlowNodeTypesContext.Provider>
    );
    const view = render(ui(graph));
    return { view, rerender: (next: FlowGraph) => view.rerender(ui(next)) };
  }
  const withKeys = ({ graph, keys }: { graph: FlowGraph; keys: string[] }) =>
    replaceNode({
      graph,
      node: { ...graph.nodes.find((node) => node.id === "alert")!, keys },
      catalog,
    });

  it("adding key 3 adds a Press 3 output and handle that can be connected; removing key 2 removes its output, handle and line", () => {
    const start = flow();
    const { view, rerender } = renderCanvas(start);
    expect(view.queryByTestId("port-alert-3")).toBeNull();

    const added = withKeys({ graph: start, keys: ["1", "2", "3", "9"] });
    rerender(added);
    expect(view.getByTestId("port-alert-3")).toBeTruthy();
    expect(
      view.getByLabelText("Drag from Press 3 of Ask for a key to a step"),
    ).toBeTruthy();
    const connected = connect({
      graph: added,
      nodeId: "alert",
      port: "3",
      to: "escalate",
    });
    rerender(connected);
    expect(
      view.getByLabelText(/Press 3 of Ask for a key: goes to Escalate/),
    ).toBeTruthy();

    const removed = withKeys({ graph: connected, keys: ["1", "3", "9"] });
    expect(removed.edges.some((edge) => edge.from.port === "2")).toBe(false);
    rerender(removed);
    expect(view.queryByTestId("port-alert-2")).toBeNull();
    expect(
      view.queryByLabelText("Drag from Press 2 of Ask for a key to a step"),
    ).toBeNull();
    expect(view.getByTestId("port-alert-3")).toBeTruthy();
  });
});
