import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { fetchApiRef } from "@checkstack/frontend-api";
import { AiApi, aiAccess } from "@checkstack/ai-common";
import { AssistantConversation } from "./AssistantConversation";

afterEach(() => cleanup());

const PERSON = userPersona({
  rules: [aiAccess.chatUse.qualifiedId, aiAccess.skillRead.qualifiedId],
});

const at = new Date("2026-07-01T09:00:00Z");
const chat = ({ id, title }: { id: string; title: string }) => ({
  id,
  title,
  integrationId: "conn-1",
  model: "small",
  permissionMode: "approve" as const,
  createdAt: at,
  updatedAt: at,
});
const message = ({ id, role, text }: { id: string; role: "user" | "assistant"; text: string }) => ({
  id,
  conversationId: "c1",
  role,
  content: { text },
  toolCalls: null,
  tokenUsage: null,
  createdAt: at,
});

/** Answers of the chat endpoint, one per turn; records what was sent. */
function fakeChat({ answers }: { answers: Array<() => Promise<Response> | Response> }) {
  const sent: Array<Record<string, unknown>> = [];
  const plugin = {
    fetch: async (_path: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      const answer = answers.shift();
      if (!answer) throw new Error("no answer prepared");
      return answer();
    },
  };
  return { sent, api: provideApi(fetchApiRef, { fetch: plugin.fetch, forPlugin: () => plugin }) };
}
const sse = (chunks: unknown[]) =>
  new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n");

const server = ({ archived = [] as ReturnType<typeof chat>[] } = {}) => {
  const chats = [chat({ id: "c1", title: "Why is checkout slow" }), chat({ id: "c2", title: "Backups" })];
  return mockApi(AiApi, {
    listChatIntegrations: async () => ({
      integrations: [
        { connectionId: "conn-1", name: "Our AI", defaultModel: "small", availableModels: ["big"] },
      ],
    }),
    listConversations: async (input) => ({ conversations: input?.archived ? archived : chats }),
    getConversation: async ({ id }) => ({
      conversation: chat({ id, title: id }),
      messages: [
        message({ id: `${id}-q`, role: "user", text: `Question of ${id}` }),
        message({ id: `${id}-a`, role: "assistant", text: `Answer of ${id}` }),
      ],
    }),
    listSkills: async () => ({ skills: [] }),
    getToolTitles: async () => ({ titles: {} }),
    deleteConversation: async () => ({ deleted: true }),
    restoreConversation: async () => ({ restored: true }),
  });
};

const click = (element: HTMLElement) => act(() => element.click());
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

async function typeMessage(text: string) {
  const box = document.querySelector<HTMLTextAreaElement>("textarea[aria-label='Message the assistant']");
  if (!box) throw new Error("no message box");
  await waitFor(() => expect(box.disabled).toBe(false));
  act(() => {
    box.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.dispatchEvent(new Event("change", { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
}

async function mount({
  answers = [],
  archived,
}: {
  answers?: Array<() => Promise<Response> | Response>;
  archived?: ReturnType<typeof chat>[];
} = {}) {
  const fake = fakeChat({ answers });
  const view = await renderPlugin({
    ui: <AssistantConversation variant="panel" initialConversationId="c1" />,
    as: PERSON,
    apis: [server({ archived })],
    overrides: [fake.api],
  });
  await view.findByText("Answer of c1");
  return { view, sent: fake.sent };
}

const calls = ({ view, name }: { view: Awaited<ReturnType<typeof mount>>["view"]; name: string }) =>
  view.calls.filter((call) => call.procedure === name).map((call) => call.input);

describe("the model of a reopened chat", () => {
  it("stays the stored one when the chat is on another connection than the first", async () => {
    const fake = fakeChat({ answers: [() => sse([])] });
    const connection = (id: string) => ({
      connectionId: id,
      name: id,
      defaultModel: `${id}-default`,
      availableModels: ["cheap"],
    });
    const view = await renderPlugin({
      ui: <AssistantConversation variant="panel" initialConversationId="c1" />,
      as: PERSON,
      apis: [
        mockApi(AiApi, {
          listChatIntegrations: async () => ({
            integrations: [connection("conn-1"), connection("conn-2")],
          }),
          listConversations: async () => ({ conversations: [] }),
          getConversation: async () => ({
            conversation: {
              ...chat({ id: "c1", title: "c1" }),
              integrationId: "conn-2",
              model: "cheap",
            },
            messages: [message({ id: "q", role: "assistant", text: "Answer of c1" })],
          }),
          listSkills: async () => ({ skills: [] }),
          getToolTitles: async () => ({ titles: {} }),
        }),
      ],
      overrides: [fake.api],
    });
    await view.findByText("Answer of c1");
    await settle();
    await typeMessage("And now?");
    await click(view.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(fake.sent).toHaveLength(1));
    expect(fake.sent[0]).toMatchObject({ connectionId: "conn-2", model: "cheap" });
  });
});

describe("a failed answer", () => {
  it("is shown once and in full, and Try again asks the same question without a second bubble", async () => {
    const reason = `The AI connection answered with an error (HTTP 400): ${"long ".repeat(40)}end`;
    const { view, sent } = await mount({
      answers: [
        () => sse([{ type: "error", errorText: reason }]),
        () => sse([{ type: "text-delta", delta: "All good" }]),
      ],
    });
    await typeMessage("Is it up?");
    click(view.getByRole("button", { name: "Send message" }));
    await view.findByText("The assistant could not answer");
    expect(view.getAllByText((_, node) => node?.textContent === reason && node.children.length === 0)).toHaveLength(1);
    click(await view.findByRole("button", { name: "Try again" }));
    await view.findByText("All good");
    expect(view.queryByText("The assistant could not answer")).toBeNull();
    expect(view.getAllByText("Is it up?")).toHaveLength(1);
    expect(sent.map((body) => [body.message, body.retry])).toEqual([
      ["Is it up?", undefined],
      ["Is it up?", true],
    ]);
  });

  it("offers no Try again once the answer already changed something", async () => {
    const { view } = await mount({
      answers: [
        () =>
          sse([
            { type: "tool-input-available", toolCallId: "t1", toolName: "catalog.createSystem" },
            {
              type: "tool-output-available",
              toolCallId: "t1",
              output: { __applied: true, toolName: "catalog.createSystem", summary: "Created X", result: {} },
            },
            { type: "error", errorText: "Lost the connection" },
          ]),
      ],
    });
    await typeMessage("Add X");
    click(view.getByRole("button", { name: "Send message" }));
    await view.findByText("The assistant could not answer");
    expect(view.getByText("Created X")).toBeTruthy();
    expect(view.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("the chats", () => {
  const openList = async (view: Awaited<ReturnType<typeof mount>>["view"]) => {
    click(view.getByRole("button", { name: /Your chats/ }));
    return view.findByRole("dialog", { name: "Your chats" });
  };

  it("stay closed behind the name of the open one, and an answer never lands in another chat", async () => {
    let release: (response: Response) => void = () => {};
    const { view } = await mount({
      answers: [() => new Promise<Response>((resolve) => { release = resolve; })],
    });
    expect(view.queryByRole("button", { name: "Backups" })).toBeNull();
    await typeMessage("Slow question");
    click(view.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(view.getByText("Slow question")).toBeTruthy());
    await openList(view);
    click(view.getByRole("button", { name: "Backups" }));
    await view.findByText("Answer of c2");
    release(sse([{ type: "text-delta", delta: "Late words" }]));
    await settle();
    expect(view.queryByText("Late words")).toBeNull();
    expect(view.queryByText("Slow question")).toBeNull();
    // Going back shows the first chat again.
    await openList(view);
    click(view.getByRole("button", { name: "Why is checkout slow" }));
    await view.findByText("Answer of c1");
  });

  it("are deleted only after the question that says the messages are gone", async () => {
    const { view } = await mount();
    await openList(view);
    click(view.getByRole("button", { name: "Delete chat Why is checkout slow" }));
    await view.findByText(/All its messages are deleted with it/);
    expect(calls({ view, name: "deleteConversation" })).toEqual([]);
    click(view.getByRole("button", { name: "Delete chat" }));
    await waitFor(() => expect(calls({ view, name: "deleteConversation" })).toEqual([{ id: "c1" }]));
    await waitFor(() => expect(view.queryByText("Answer of c1")).toBeNull());
  });

  it("an older version archived can be restored", async () => {
    const { view } = await mount({ archived: [chat({ id: "old", title: "Old chat" })] });
    await openList(view);
    click(view.getByRole("button", { name: "Archived chats (1)" }));
    click(await view.findByRole("button", { name: "Restore chat Old chat" }));
    await waitFor(() => expect(calls({ view, name: "restoreConversation" })).toEqual([{ id: "old" }]));
  });

  it("say nothing about an archive to people who never had one", async () => {
    const { view } = await mount();
    await openList(view);
    expect(view.queryByRole("button", { name: /Archived chats/ })).toBeNull();
  });
});
