import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { Navigate, Route, Routes } from "react-router";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  VoiceApi,
  defaultCallFlowGraph,
  validateCallFlow,
  voiceAccess,
  type CallFlowSummary,
  type StoredCallFlow,
  type VoiceStatus,
} from "@checkstack/voice-common";
import { AuthApi } from "@checkstack/auth-common";
import { ProblemsApi, type ProblemSummary } from "@checkstack/problems-common";
import { AssistantPreview } from "../components/AssistantPreview";
import { CallBuilderPage } from "./CallBuilderPage";
import { VoiceSettingsPage } from "./VoiceSettingsPage";
import {
  mockFlowEditorRpcs,
  registerBuiltInEditors,
  testNodeTypes,
} from "../flow-editor/test-support";

const { catalog } = testNodeTypes();

// The voice plugin's own editors sit in the slot, as when the app loads the plugin.
beforeEach(() => registerBuiltInEditors());
afterEach(() => cleanup());

const MANAGE = voiceAccess.callFlow.manage.qualifiedId;
const READ = voiceAccess.callFlow.read.qualifiedId;
const OPERATE = voiceAccess.callFlow.operate.qualifiedId;
const PROVIDER = voiceAccess.provider.qualifiedId;

const stored: StoredCallFlow = {
  id: "f1",
  name: "Platform alert call",
  scope: { kind: "global" },
  isDefault: true,
  language: "en",
  graph: defaultCallFlowGraph(),
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};
const summary: CallFlowSummary = {
  id: "f1",
  name: "Platform alert call",
  scope: { kind: "global" },
  isDefault: true,
  language: "en",
  nodeCount: 3,
  updatedAt: "2026-12-01T00:00:00Z",
};

const status = async (): Promise<VoiceStatus> => ({
  tts: { available: true, engineId: "espeak-ng" },
  activeProviderId: "fake",
  activeProviderUsesPlatformSpeech: false,
  hasPhoneNumber: true,
      languages: [],
  speech: {
    recognition: {
      available: false,
      reason: "The speech model is not installed.",
    },
    assistant: { available: false },
  },
});

describe("call builder page", () => {
  const renderNew = ({
    rules = [MANAGE, READ, OPERATE],
    createCallFlow,
  }: {
    rules?: string[];
    createCallFlow?: (i: unknown) => Promise<StoredCallFlow>;
  } = {}) =>
    renderPlugin({
      ui: <CallBuilderPage />,
      as: userPersona({ rules }),
      apis: [
        mockApi(VoiceApi, {
          ...mockFlowEditorRpcs(),
          getVoiceStatus: status,
          createCallFlow: createCallFlow ?? (async () => stored),
          getCall: async () => null,
        }),
      ],
    });

  it("opens with the default call text, its sections, a live script preview and no problems", async () => {
    const view = await renderNew();
    expect(await view.findByText("New call flow")).toBeTruthy();
    expect(view.getAllByText("Call flow").length).toBeGreaterThan(0);
    expect(view.getAllByText("Preview and test").length).toBeGreaterThan(0);
    expect(view.getByText("No problems found.")).toBeTruthy();
    // The script is rendered by the backend once the edit rests.
    expect(
      (await view.findAllByText(/High error rate on Checkout API/)).length,
    ).toBeGreaterThan(0);
    expect(view.getByRole("combobox", { name: "Language" })).toBeTruthy();
    expect(view.getByRole("combobox", { name: "Start with" })).toBeTruthy();
  });

  it("shows validation problems live and does not save: Save names what to fix", async () => {
    const view = await renderNew();
    fireEvent.click(
      await view.findByRole("button", { name: /create call flow/i }),
    );
    expect(view.getAllByText("Enter a name.").length).toBeGreaterThan(0);
    expect(view.calls.some((call) => call.procedure === "createCallFlow")).toBe(
      false,
    );
  });

  it("creates the flow with the name and the graph", async () => {
    const view = await renderNew();
    const name = await view.findByLabelText(/Name/);
    act(() => {
      name.focus();
      fireEvent.focusIn(name);
    });
    fireEvent.change(name, { target: { value: "Platform alert call" } });
    fireEvent.keyUp(name);
    fireEvent.click(view.getByRole("button", { name: /create call flow/i }));
    await waitFor(() => {
      const call = view.calls.find((c) => c.procedure === "createCallFlow");
      expect(call?.input).toMatchObject({
        name: "Platform alert call",
        graph: { entryNodeId: "alert" },
      });
      const graph = (call?.input as { graph: unknown }).graph;
      expect(validateCallFlow({ graph, catalog }).valid).toBe(true);
      expect((graph as { nodes: unknown[] }).nodes).toHaveLength(
        defaultCallFlowGraph().nodes.length,
      );
    });
  });

  it("adding a keypress node without a prompt blocks the save and names the node", async () => {
    const view = await renderNew();
    await view.findByText("New call flow");
    fireEvent.click(
      view.getByRole("button", { name: "Add step: Ask for a key" }),
    );
    expect(
      (await view.findAllByText(/enter the text/i)).length,
    ).toBeGreaterThan(0);
    // The new node is also unreachable and has unconnected outputs; the list says so.
    expect(view.getAllByText(/The call never gets to/).length).toBeGreaterThan(0);
    expect(view.getAllByText(/has no next step/).length).toBeGreaterThan(0);
    fireEvent.click(view.getByRole("button", { name: /create call flow/i }));
    expect(view.calls.some((call) => call.procedure === "createCallFlow")).toBe(
      false,
    );
  });

  it("turns a say node into an assistant-written one with a required fallback", async () => {
    const view = await renderNew();
    await view.findByText("New call flow");
    fireEvent.click(view.getByRole("button", { name: "Add step: Say" }));
    const toggle = await view.findByRole("switch", {
      name: /Written by the assistant/,
    });
    fireEvent.click(toggle);
    expect(await view.findByLabelText(/Instruction/)).toBeTruthy();
    expect(view.getByLabelText(/Fallback text/)).toBeTruthy();
    // The node type's own schema (on the backend) says the fallback is required.
    expect(
      (await view.findAllByText(/enter a fallback text/i)).length,
    ).toBeGreaterThan(0);
  });

  it("turns away someone without the manage rule (a read-only member cannot create)", async () => {
    const view = await renderNew({ rules: [READ] });
    await waitFor(() =>
      expect(view.queryByText("Access denied")).not.toBeNull(),
    );
    expect(
      view.queryByRole("button", { name: /create call flow/i }),
    ).toBeNull();
  });
});

describe("voice settings page", () => {
  const renderHome = ({
    rules,
    secretStored = false,
    active = true,
    ownVoice = true,
    voiceStatus = status,
  }: {
    rules: string[];
    secretStored?: boolean;
    active?: boolean;
    /** The provider speaks by itself, like Twilio. */
    ownVoice?: boolean;
    voiceStatus?: typeof status;
  }) =>
    renderPlugin({
      ui: <VoiceSettingsPage />,
      as: userPersona({ rules }),
      apis: [
        mockApi(AuthApi, { getTeams: async () => [] }),
        mockApi(VoiceApi, {
          listCallFlows: async () => ({ flows: [summary] }),
          listProviders: async () => ({
            providers: [
              {
                id: "fake",
                displayName: "Fake",
                active,
                configured: true,
                supportsTest: true,
                usesPlatformSpeech: !ownVoice,
              },
            ],
          }),
          getVoiceStatus: voiceStatus,
          getProviderConfig: async () => ({
            providerId: "fake",
            displayName: "Fake",
            schema: {
              type: "object",
              properties: {
                password: { type: "string", "x-secret": true, title: "Password" },
              },
            },
            storedSecretFields: secretStored ? ["password"] : [],
          }),
        }),
      ],
    });

  it("lists the flows with their scope and default marker, and offers New call flow to a manager", async () => {
    const view = await renderHome({ rules: [MANAGE, READ, OPERATE, PROVIDER] });
    expect(await view.findByText("Platform alert call")).toBeTruthy();
    expect(view.getByText("Default for everyone")).toBeTruthy();
    expect(view.getByText("Everyone")).toBeTruthy();
    expect(view.getAllByText("New call flow").length).toBeGreaterThan(0);
  });

  it("a manager opens a flow by its name and cannot delete the default one", async () => {
    const view = await renderHome({ rules: [MANAGE, READ] });
    const name = await view.findByRole("link", {
      name: "Platform alert call",
    });
    expect(name.getAttribute("href")).toBe("/settings/voice/builder/f1");
    fireEvent.click(view.getByRole("button", { name: /More actions/ }));
    const item = await view.findByRole("menuitem", { name: /Delete/ });
    expect(item.textContent).toContain("Make another flow the default first.");
  });

  it("offers 'leave empty to keep' only for a secret that is actually stored", async () => {
    const fresh = await renderHome({ rules: [MANAGE, READ, OPERATE, PROVIDER] });
    await fresh.findByText("Platform alert call");
    await waitFor(() => expect(fresh.queryByText("Password")).not.toBeNull());
    expect(fresh.queryByPlaceholderText("••••••••")).toBeNull();
    cleanup();
    const stored = await renderHome({
      rules: [MANAGE, READ, OPERATE, PROVIDER],
      secretStored: true,
    });
    await waitFor(() =>
      expect(stored.queryByPlaceholderText("••••••••")).not.toBeNull(),
    );
  });

  it("reports a missing voice only for a provider that speaks with ours", async () => {
    const voiceStatus = async () => ({
      ...(await status()),
      tts: { available: false, engineId: null, reason: "No voice is installed." },
    });
    const rules = [MANAGE, READ, OPERATE, PROVIDER];
    const sip = await renderHome({ rules, ownVoice: false, voiceStatus });
    expect(await sip.findByText("Calls have no voice")).toBeTruthy();
    cleanup();
    const twilio = await renderHome({ rules, voiceStatus });
    await waitFor(() => expect(twilio.queryByText("Password")).not.toBeNull());
    await waitFor(() =>
      expect(twilio.calls.some((call) => call.procedure === "getVoiceStatus")).toBe(true),
    );
    expect(twilio.queryByText("Calls have no voice")).toBeNull();
  });

  // Regression (fin/3): a new installation opened with the first provider of
  // the list chosen, which in development was the fake one.
  it("chooses no provider for the reader while none is active", async () => {
    const view = await renderHome({ rules: [MANAGE, READ, OPERATE, PROVIDER], active: false });
    expect(await view.findByText("No provider places calls yet. Choose one to set it up.")).toBeTruthy();
    expect(view.getByRole("radio", { name: /Fake/ }).getAttribute("aria-checked")).toBe("false");
    expect(view.queryByText("Password")).toBeNull();
    fireEvent.click(view.getByRole("radio", { name: /Fake/ }));
    await waitFor(() => expect(view.queryByText("Password")).not.toBeNull());
  });

  it("shows a reader the flows without New, Edit or Delete", async () => {
    const view = await renderHome({ rules: [READ] });
    expect(await view.findByText("Platform alert call")).toBeTruthy();
    expect(view.queryByText("New call flow")).toBeNull();
    // The builder is an editor only, so there is nothing for a reader to open.
    expect(view.queryByRole("link", { name: /Platform alert call/ })).toBeNull();
    expect(view.queryByRole("link", { name: /Edit/ })).toBeNull();
    expect(view.queryByRole("button", { name: /Delete/ })).toBeNull();
  });
});

describe("call builder: assistant preview and listen steps", () => {
  const problem = {
    id: "p1",
    kindId: "healthcheck.failing",
    kindLabel: "Health check",
    icon: "Activity",
    title: "Checkout API failing",
    summary: "Error rate 12%",
    severity: "critical",
    state: "open",
    systemId: null,
    environmentId: null,
    openedAt: new Date("2026-12-18T09:00:00Z"),
    lastBadAt: new Date("2026-12-18T09:00:00Z"),
    recoveringSince: null,
    closeAt: null,
    closedAt: null,
    flapCount: 0,
    flapStartedAt: null,
    occurrence: 1,
    responderUserId: null,
    responderName: null,
    href: "/problems/p1",
  } as unknown as ProblemSummary;

  const type = (element: HTMLElement, value: string) => {
    act(() => {
      element.focus();
      fireEvent.focusIn(element);
    });
    fireEvent.change(element, { target: { value } });
    fireEvent.keyUp(element);
  };

  const render = ({
    rules = [MANAGE, READ, OPERATE],
    preview,
  }: {
    rules?: string[];
    preview?: (input: unknown) => Promise<unknown>;
  } = {}) =>
    renderPlugin({
      ui: <CallBuilderPage />,
      as: userPersona({ rules }),
      apis: [
        mockApi(VoiceApi, {
          ...mockFlowEditorRpcs(),
          getVoiceStatus: status,
          getCall: async () => null,
          previewAssistantText: (preview ??
            (async () => ({
              text: "A problem was detected.",
              usedFallback: true,
              reason:
                "No AI connection is configured, so calls speak the fallback text.",
            }))) as never,
        }),
        mockApi(ProblemsApi, {
          listProblems: async () => ({ problems: [problem], total: 1 }),
        }),
      ],
    });

  async function openAssistantStep(view: Awaited<ReturnType<typeof render>>) {
    await view.findByText("New call flow");
    fireEvent.click(view.getByRole("button", { name: "Add step: Say" }));
    fireEvent.click(
      await view.findByRole("switch", { name: /Written by the assistant/ }),
    );
    type(
      await view.findByLabelText(/Instruction/),
      "Briefly describe what happened.",
    );
    type(view.getByLabelText(/Fallback text/), "A problem was detected.");
  }

  it("previews the assistant text with a recent problem and marks the fallback", async () => {
    const view = await render();
    await openAssistantStep(view);
    fireEvent.click(await view.findByRole("button", { name: /Preview text/ }));
    expect(await view.findByText("Fallback text")).toBeTruthy();
    expect(view.getByText(/No AI connection is configured/)).toBeTruthy();
    const call = view.calls.find((c) => c.procedure === "previewAssistantText");
    expect(call?.input).toMatchObject({
      instruction: "Briefly describe what happened.",
      fallback: "A problem was detected.",
      // The step's time budget travels with the preview: it is held to it, as a call is.
      budgetSeconds: 4,
      // The flow's language, so a German flow is previewed in German.
      language: "en",
      variables: {
        "problem.title": "Checkout API failing",
        "problem.severity": "critical",
      },
    });
  });

  it("shows the composed text as written by the assistant when the assistant answered", async () => {
    const view = await render({
      preview: async () => ({
        text: "Checkout is failing, twelve percent of orders.",
        usedFallback: false,
      }),
    });
    await openAssistantStep(view);
    fireEvent.click(await view.findByRole("button", { name: /Preview text/ }));
    expect(
      await view.findByText("Checkout is failing, twelve percent of orders."),
    ).toBeTruthy();
    expect(view.getByText("Assistant text")).toBeTruthy();
  });

  it("offers no preview to someone who may not operate call flows, and a button to someone who may", async () => {
    const props = {
      instruction: "Say it.",
      fallback: "Fallback.",
      maxWords: 20,
      budgetSeconds: 4,
      language: "de" as const,
    };
    const apis = [
      mockApi(VoiceApi, {
        previewAssistantText: async () => ({ text: "x", usedFallback: false }),
      }),
      mockApi(ProblemsApi, {
        listProblems: async () => ({ problems: [problem], total: 1 }),
      }),
    ];
    const denied = await renderPlugin({
      ui: <AssistantPreview {...props} />,
      as: userPersona({ rules: [READ] }),
      apis,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(denied.queryByRole("button", { name: /Preview text/ })).toBeNull();
    expect(denied.queryByText("Preview with a recent problem")).toBeNull();
    cleanup();
    const allowed = await renderPlugin({
      ui: <AssistantPreview {...props} />,
      as: userPersona({ rules: [OPERATE] }),
      apis,
    });
    expect(
      await allowed.findByRole("button", { name: /Preview text/ }),
    ).toBeTruthy();
  });

  it("shows a listen node's spoken answers, the assistant mode explanation and the spoken-answers warning", async () => {
    const listenFlow: StoredCallFlow = {
      ...stored,
      graph: {
        entryNodeId: "ask",
        nodes: [
          {
            id: "ask",
            type: "voice.listen",
            prompt: { en: "Can you take this?" },
            timeoutSeconds: 6,
            maxSeconds: 5,
            mode: "keywords",
            keys: ["1"],
            intents: [
              {
                id: "acknowledge",
                label: "Acknowledge",
                phrases: { en: ["yes"] },
              },
            ],
            maxRetries: 1,
            transcribeSeconds: 14,
          },
          {
            id: "ack",
            type: "voice.action",
            action: "acknowledge",
          },
        ],
        edges: [
          { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "ack" },
          { from: { nodeId: "ask", port: "1" }, to: "ack" },
          { from: { nodeId: "ask", port: "no-answer" }, to: "ask" },
          { from: { nodeId: "ask", port: "not-understood" }, to: "ask" },
        ],
      },
    };
    const view = await renderPlugin({
      ui: (
        <Routes>
          <Route path="/" element={<Navigate to="/builder/f1" />} />
          <Route path="/builder/:flowId" element={<CallBuilderPage />} />
        </Routes>
      ),
      as: userPersona({ rules: [MANAGE, READ, OPERATE] }),
      apis: [
        mockApi(VoiceApi, {
          ...mockFlowEditorRpcs(),
          getVoiceStatus: status,
          getCall: async () => null,
          getCallFlow: async () => listenFlow,
        }),
        mockApi(ProblemsApi, {
          listProblems: async () => ({ problems: [], total: 0 }),
        }),
      ],
    });
    expect(await view.findByText("Spoken answers")).toBeTruthy();
    // The speech time budget shows the step's own value, and the platform default for the assistant's.
    expect(
      (view.getByLabelText(/Time to hear the answer/) as HTMLInputElement)
        .value,
    ).toBe("14");
    expect(view.queryByLabelText(/Time for the assistant/)).toBeNull();
    expect(
      await view.findByText("Spoken answers are not enabled yet"),
    ).toBeTruthy();
    expect(view.queryByText("No AI connection")).toBeNull();
    fireEvent.click(
      view.getByRole("switch", {
        name: /Let the assistant understand other answers/,
      }),
    );
    expect(await view.findByText("No AI connection")).toBeTruthy();
    expect(
      (view.getByLabelText(/Time for the assistant/) as HTMLInputElement).value,
    ).toBe("12");
  });
});
