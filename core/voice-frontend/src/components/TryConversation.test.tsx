import "@checkstack/test-utils-frontend/setup";
import {
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ProblemsApi, type ProblemSummary } from "@checkstack/problems-common";
import {
  VoiceApi,
  voiceAccess,
  type AssistantDetails,
  type FlowGraph,
  type TryConversationInput,
  type TryConversationOutput,
} from "@checkstack/voice-common";
import { detailsText } from "../assistant-details.logic";
import { AssistantDetailsView } from "./AssistantDetailsView";
import { TryConversation, problemInput, turnNote } from "./TryConversation";

const details: AssistantDetails = {
  connection: { name: "Office model", model: "small-model" },
  totalMs: 2500,
  requests: [
    {
      ms: 2400,
      finishReason: "stop",
      inputTokens: 100,
      outputTokens: 20,
      text: "<img src=x onerror=alert(1)>",
      error: { status: 429, message: "Rate limit reached" },
    },
  ],
  tools: [{ name: "problems_listProblems", ok: false, ms: 5, error: "boom" }],
  dropped: [{ rule: "claims a change", match: "I acknowledged it" }],
  problem: { kind: "request", status: 429, message: "Rate limit reached" },
};

afterEach(cleanup);

describe("AssistantDetailsView", () => {
  it("shows everything once opened, with model output as plain text", async () => {
    const view = await renderPlugin({
      ui: <AssistantDetailsView details={details} />,
    });
    expect(view.queryByText("AI request failed")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Details" }));
    expect(view.getAllByText("HTTP 429: Rate limit reached")).toHaveLength(2);
    expect(view.getByText("small-model (Office model)")).toBeTruthy();
    expect(view.getByText('claims a change ("I acknowledged it")')).toBeTruthy();
    expect(view.getByText("failed, 0.0 s: boom")).toBeTruthy();
    expect(view.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
    expect(view.container.querySelector("img")).toBeNull();
    expect(view.getByRole("button", { name: /Copy details/ })).toBeTruthy();
  });

  it("copies the same as plain text", () => {
    expect(detailsText({ details })).toContain(
      "AI request failed: HTTP 429: Rate limit reached",
    );
  });
});

const listening: FlowGraph = {
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.listen",
      prompt: { en: "Ask me." },
      mode: "assistant",
    },
  ],
  edges: [],
};

const state: TryConversationOutput["state"] = {
  status: "waiting",
  stepId: "ask",
  visits: { ask: 1 },
  composed: {},
};

const open = async (flow: FlowGraph, seen: TryConversationInput[]) =>
  renderPlugin({
    ui: <TryConversation graph={flow} language="en" blocked={undefined} />,
    as: userPersona({ rules: [voiceAccess.callFlow.operate.qualifiedId] }),
    apis: [
      mockApi(VoiceApi, {
        tryConversation: async (
          input: TryConversationInput,
        ): Promise<TryConversationOutput> => {
          seen.push(input);
          return input.transcript === undefined
            ? { state, said: ["Ask me."], ended: false }
            : {
                state,
                said: ["Since noon."],
                ended: false,
                handled: "answered",
                details,
              };
        },
      }),
      mockApi(ProblemsApi, {
        listProblems: async () => ({ problems: [], total: 0 }) as never,
      }),
    ],
  });

describe("TryConversation", () => {
  it("is absent for a flow without an assistant step", async () => {
    const flow = { ...listening, nodes: [{ id: "ask", type: "voice.hangup" }] };
    const view = await open(flow, []);
    expect(view.queryByText("Try the conversation")).toBeNull();
  });

  it("keeps the conversation going, sends the state back and starts again", async () => {
    const seen: TryConversationInput[] = [];
    const view = await open(listening, seen);
    fireEvent.click(
      await view.findByRole("button", { name: "Start conversation" }),
    );
    expect(await view.findByText("Ask me.")).toBeTruthy();
    const input = view.getByLabelText("The person says");
    act(() => {
      input.focus();
      fireEvent.focusIn(input);
    });
    fireEvent.change(input, { target: { value: "Since when?" } });
    fireEvent.keyUp(input);
    const say = view.getByRole("button", { name: "Say" });
    await waitFor(() => expect(say.hasAttribute("disabled")).toBe(false));
    fireEvent.click(say);
    expect(await view.findByText("Since noon.")).toBeTruthy();
    expect(view.getByText("Since when?")).toBeTruthy();
    expect(view.getByRole("button", { name: "Details" })).toBeTruthy();
    expect(seen[1]).toMatchObject({ transcript: "Since when?", state });
    expect(seen[0]!.variables["problem.title"]).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Start again" }));
    await waitFor(() => expect(view.queryByText("Since noon.")).toBeNull());
  });

});

describe("problemInput", () => {
  const problem: ProblemSummary = {
    ...({} as ProblemSummary),
    id: "p1",
    systemId: "s1",
    title: "Down",
    severity: "critical",
    openedAt: new Date(),
  };

  it("passes the ids of a real problem, and none for the sample", () => {
    expect(problemInput({ problem }).facts).toEqual({
      problem: "p1",
      system: "s1",
    });
    expect(
      problemInput({ problem: { ...problem, systemId: null } }).facts,
    ).toEqual({ problem: "p1" });
    expect(problemInput({ problem: undefined }).facts).toBeUndefined();
  });
});

describe("turnNote", () => {
  it("says that the assistant ended the call", () => {
    const note = turnNote({
      result: {
        state: { status: "done", visits: {}, composed: {} },
        said: ["The alert stays open. Goodbye."],
        handled: "answered",
        hungUp: true,
        ended: true,
      },
    });
    expect(note).toContain("ended the call");
  });
});
