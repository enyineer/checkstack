import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { MessagesSquare, Plus, Send, Sparkles } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  LoadingSpinner,
  QueryErrorState,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Textarea,
  cn,
  useConfirm,
  useInitOnceForKey,
  usePerformance,
} from "@checkstack/ui";
import { doneText, resolveRoute } from "@checkstack/common";
import { integrationAccess, integrationRoutes } from "@checkstack/integration-common";
import {
  accessApiRef,
  isObjectMissing,
  readyData,
  useApi,
  usePluginClient,
  usePluginQueryInvalidation,
} from "@checkstack/frontend-api";
import {
  AiApi,
  OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID,
  pluginMetadata,
  type AiPermissionMode,
  type ChatPageContext,
} from "@checkstack/ai-common";
import { useChatTurn } from "../lib/use-chat-turn";
import { buildModelOptions } from "../lib/model-options.logic";
import { decideNewChatAction } from "../lib/new-chat.logic";
import { deriveModeToggleValue, buildModeUpdate } from "../lib/mode-toggle.logic";
import type { ChatMessage } from "../lib/chat-state";
import { chatTitle } from "../lib/chat-title.logic";
import { collectToolNames } from "../lib/tool-title";
import { ChatErrorNotice, ChatPausedNotice } from "./ChatNotice";
import { ChatList, type ChatListEntry } from "./ChatList";
import { ChatMessageRow } from "./ChatMessageRow";
import { ChatSettings } from "./ChatSettings";
import { SkillInUse, SkillPicker } from "./SkillPicker";

/**
 * Seed prompts for the chat empty state. They double as orientation: the first
 * group teaches Checkstack's core concepts ("Explain SLOs", "How do I add a
 * system?") so a new operator can use the assistant to learn the product, not
 * just to run tasks. Clicking one drops it into the composer (it is not
 * auto-sent), so the operator can edit before sending.
 */
/**
 * The message sent when the operator resumes a turn the server paused because
 * it was restarting. The paused turn's user message is already saved, so this
 * only asks the model to carry on.
 */
const RESUME_PROMPT = "Please continue where you left off.";

const CHAT_EXAMPLE_PROMPTS = [
  "Explain SLOs and how they relate to health checks",
  "How do I add a system to the catalog?",
  "Summarize the open incidents",
  "Draft an automation that alerts the person on call when the API health check fails",
] as const;

/** Seed prompts in the panel, where the current page is the subject. */
const PANEL_EXAMPLE_PROMPTS = [
  "What am I looking at?",
  "Is anything wrong here?",
  "What changed recently?",
] as const;

export interface AssistantConversationProps {
  /**
   * `page`: the full view (conversation list beside the chat). `panel`: the
   * narrow right-hand panel. There, and on every screen below 1024 px, the list
   * opens as a sheet from the header, so the chat itself has the screen.
   */
  variant: "page" | "panel";
  /** Conversation to open first (from `?conversation=` or the panel's memory). */
  initialConversationId?: string;
  /** Called when the open conversation changes (or is cleared). */
  onConversationChange?: (conversationId: string | undefined) => void;
  /** Page context sent with each user turn (panel only). */
  pageContext?: ChatPageContext;
  /** Rendered above the composer, e.g. the panel's page-context chip. */
  composerAccessory?: React.ReactNode;
  /**
   * Text to put in the composer (a request queued by `useOpenAssistant`).
   * Applied once per `id`; the user still reviews and sends it.
   */
  prefill?: { id: number; text: string };
}

/**
 * The assistant conversation: streams a server-side agent loop; read tools
 * auto-run, mutating/destructive tools surface a confirm card. Shared by the
 * full view (`/assistant`) and the Assistant right-hand panel. The model picker
 * defaults to the selected integration's `defaultModel`.
 */
export function AssistantConversation({
  variant,
  initialConversationId,
  onConversationChange,
  pageContext,
  composerAccessory,
  prefill,
}: AssistantConversationProps) {
  const compact = variant === "panel";
  const ai = usePluginClient(AiApi);
  const refreshPlugin = usePluginQueryInvalidation();
  const accessApi = useApi(accessApiRef);
  const { allowed: canAddConnection } = accessApi.useAccess(integrationAccess.manage);
  const integrationsQuery = ai.listChatIntegrations.useGatedQuery();
  const conversationsQuery = ai.listConversations.useGatedQuery();
  // Before 1.0 "Delete" only archived a chat. Those chats are still here; the
  // list offers them as long as there are any.
  const archivedQuery = ai.listConversations.useGatedQuery({ archived: true });

  const [conversationId, setConversationId] = useState<string | undefined>();
  const [connectionId, setConnectionId] = useState<string | undefined>();
  const [model, setModel] = useState<string | undefined>();
  // The conversation's permission mode (Approve/Auto). Defaults to the safe
  // `approve`; hydrated from the loaded conversation and persisted via
  // updateConversation. Governs the mutate tool branch only (server-side).
  const [permissionMode, setPermissionMode] =
    useState<AiPermissionMode>("approve");
  const [input, setInput] = useState("");
  const appliedPrefillRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!prefill || appliedPrefillRef.current === prefill.id) return;
    appliedPrefillRef.current = prefill.id;
    setInput(prefill.text);
  }, [prefill]);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Report the open conversation to the host (URL / panel memory) when it
  // changes. The first render is skipped so the initial (still undefined)
  // state does not clear a conversation the host asked to open.
  const reportedRef = useRef<string | undefined>(initialConversationId);
  useEffect(() => {
    if (reportedRef.current === conversationId) return;
    reportedRef.current = conversationId;
    onConversationChange?.(conversationId);
  }, [conversationId, onConversationChange]);

  // The operator's browser timezone, surfaced as a hint (the hook sends it).
  const browserTimeZone = useMemo<string | undefined>(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return;
    }
  }, []);

  const {
    messages,
    setMessages,
    streaming,
    error,
    interrupted,
    send,
    sendDecision,
    retry,
    canRetry,
    detach,
  } = useChatTurn();

  // Tool titles are owned by the plugins that define the tools: resolve every
  // tool the conversation shows (a live turn or a stored one) through the
  // registry instead of guessing a name from the id.
  const toolNames = useMemo(() => collectToolNames({ messages }), [messages]);
  const toolTitles = readyData(
    ai.getToolTitles.useGatedQuery(
      { names: toolNames },
      { enabled: toolNames.length > 0 },
    ),
  )?.titles;

  // The chat body renders the integrations read's loading / error / denied
  // states before "The assistant needs an AI connection"; this feeds the pickers.
  const integrationsData = readyData(integrationsQuery);
  const integrations = useMemo(
    () => integrationsData?.integrations ?? [],
    [integrationsData],
  );
  const selectedIntegration = useMemo(
    () => integrations.find((i) => i.connectionId === connectionId),
    [integrations, connectionId],
  );

  // Skills available for chat (builtin + global user skills), for the picker.
  const skillsQuery = ai.listSkills.useGatedQuery({ target: "chat" });
  const skillsData = readyData(skillsQuery);
  const chatSkills = useMemo(() => skillsData?.skills ?? [], [skillsData]);
  const [skillId, setSkillId] = useState<string | undefined>();
  const [skillBrowserOpen, setSkillBrowserOpen] = useState(false);
  const activeSkill = useMemo(
    () => chatSkills.find((s) => s.id === skillId),
    [chatSkills, skillId],
  );
  const applySkill = (id?: string) => {
    setSkillId(id);
    setSkillBrowserOpen(false);
    const skill = id ? chatSkills.find((s) => s.id === id) : undefined;
    if (skill?.promptTemplate && input.trim().length === 0) {
      setInput(skill.promptTemplate);
    }
  };

  const createConversation = ai.createConversation.useMutation();
  const updateConversation = ai.updateConversation.useMutation();
  const deleteConversation = ai.deleteConversation.useMutation({
    toast: { ok: doneText({ thing: "Chat", done: "deleted" }), fail: "Could not delete the chat" },
  });
  const restoreConversation = ai.restoreConversation.useMutation({
    toast: { ok: "The chat is back in your list.", fail: "Could not restore the chat" },
  });
  const confirm = useConfirm();
  // The stored chat to show. `opening` counts how often one was opened: going
  // back to a chat shows it from the store again, a background refetch does not.
  const [loadId, setLoadId] = useState<string | undefined>(
    initialConversationId,
  );
  const [opening, setOpening] = useState(0);
  const loadedRead = ai.getConversation.useGatedQuery(
    { id: loadId ?? "" },
    { enabled: Boolean(loadId), gcTime: 0 },
  );
  const loadedConversation = loadId ? readyData(loadedRead) : undefined;
  const [listOpen, setListOpen] = useState(false);

  // Default the picker to the first integration + its defaultModel.
  // eslint-disable-next-line checkstack/no-state-seed-in-effect -- one-time default selection guarded by `!connectionId`, not editable form state; nothing to clobber once the user (or the load seed) picks a connection.
  useEffect(() => {
    if (!connectionId && integrations.length > 0) {
      setConnectionId(integrations[0].connectionId);
      setModel(integrations[0].defaultModel);
    }
  }, [integrations, connectionId]);

  // When the integration changes, default the model to its defaultModel. Keyed
  // on connectionId so a background refetch of `integrations` does not clobber
  // a model the user has since picked manually.
  useInitOnceForKey({
    value: selectedIntegration,
    key: connectionId,
    onInit: (integration) => {
    setModel(integration.defaultModel);
  },
  });

  const { isLowPower } = usePerformance();
  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: isLowPower ? "auto" : "smooth",
      block: "nearest",
    });
  }, [messages, isLowPower]);

  const conversationsData = readyData(conversationsQuery);
  const conversations = useMemo(
    () => conversationsData?.conversations ?? [],
    [conversationsData],
  );
  const archivedChats = readyData(archivedQuery)?.conversations ?? [];
  // The chat list is history, not a verdict; a failed load says so instead of
  // looking like "no chats yet".
  const chatsError =
    conversationsQuery.state === "error"
      ? conversationsQuery.error
      : archivedQuery.state === "error"
        ? archivedQuery.error
        : undefined;

  const startNewConversation = async () => {
    setListOpen(false);
    detach();
    // Nothing stored is open any more, so the previous chat can be opened again.
    setLoadId(undefined);
    // Dedupe: if the open conversation is already an empty untitled draft,
    // reuse it instead of spawning another "Untitled chat" row.
    const current = conversations.find((c) => c.id === conversationId);
    const action = decideNewChatAction({
      current: current ? { id: current.id, title: current.title } : undefined,
      messages: messages.map((m) => ({ text: m.text })),
    });
    if (action.kind === "reuse") {
      setConversationId(action.conversationId);
      setMessages([]);
      return;
    }
    const conv = await createConversation.mutateAsync({
      integrationId: connectionId,
      model,
      permissionMode,
    });
    setConversationId(conv.id);
    setMessages([]);
  };

  const openConversation = (id: string) => {
    setListOpen(false);
    if (id === conversationId) return;
    detach();
    setMessages([]);
    setConversationId(undefined);
    setLoadId(id);
    setOpening((count) => count + 1);
  };

  // The chat and its messages are gone for good; the record of what the
  // assistant changed stays with the things it changed.
  const requestDelete = async (chat: ChatListEntry) => {
    const confirmed = await confirm.confirmDelete({
      type: "chat",
      name: chatTitle({ title: chat.title }),
      loses: "All its messages are deleted with it.",
    });
    if (!confirmed) return;
    // The toast says why it failed; the chat stays open then.
    const deleted = await deleteConversation.mutateAsync({ id: chat.id }).catch(() => {});
    if (deleted && (chat.id === conversationId || chat.id === loadId)) {
      detach();
      setConversationId(undefined);
      setLoadId(undefined);
      setMessages([]);
    }
  };

  // When a conversation loads, hydrate the local message list from its
  // persisted transcript (shared Postgres, readable on any pod). Seed ONCE per
  // conversation id: a naive `useEffect([data])` would re-seed on every
  // background refetch and wipe the just-streamed turn's confirm cards and
  // tool-step parts (those live only in client state).
  useInitOnceForKey({
    value: loadedConversation,
    key: loadedConversation ? `${opening}:${loadedConversation.conversation.id}` : undefined,
    onInit: (result) => {
      setConversationId(result.conversation.id);
      if (result.conversation.model) setModel(result.conversation.model);
      if (result.conversation.integrationId)
        setConnectionId(result.conversation.integrationId);
      setPermissionMode(
        deriveModeToggleValue({
          conversationMode: result.conversation.permissionMode,
        }),
      );
      setMessages(
        result.messages
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map((m): ChatMessage => {
            const text =
              typeof m.content.text === "string" ? m.content.text : "";
            const role = m.role === "user" ? "user" : "assistant";
            // The persisted transcript only stores rendered text, so a
            // reloaded assistant turn is a single text part.
            return {
              id: m.id,
              role,
              text,
              parts:
                role === "assistant" && text ? [{ kind: "text", text }] : [],
              streaming: false,
            };
          }),
      );
    },
  });

  // The chat turn streams via a raw fetch (not an oRPC mutation), so it does
  // not auto-invalidate this plugin's queries. After a turn the backend may
  // have auto-titled the conversation, so refresh this plugin's queries. The
  // getConversation refetch is harmless: hydration seeds once per id.
  const refreshAfterTurn = () => refreshPlugin(pluginMetadata);

  const onSend = async () => {
    if (!input.trim() || !connectionId) return;
    let convId = conversationId;
    if (!convId) {
      const conv = await createConversation.mutateAsync({
        integrationId: connectionId,
        model,
        permissionMode,
      });
      convId = conv.id;
      setConversationId(conv.id);
      setLoadId(undefined);
    }
    const text = input;
    setInput("");
    await send({
      conversationId: convId,
      connectionId,
      model,
      text,
      skillId,
      pageContext,
    });
    void refreshAfterTurn();
  };

  // The operator clicked a chip (or typed) on an `askOperator` question card:
  // send that answer as their next user message.
  const onAnswer = (answer: string) => {
    const text = answer.trim();
    if (!text || !connectionId || !conversationId || streaming) return;
    void send({
      conversationId,
      connectionId,
      model,
      text,
      skillId,
      pageContext,
    }).then(refreshAfterTurn);
  };

  // After the operator applies/declines a confirm card, stream the model's
  // acknowledgment so the conversation continues. The apply itself already ran
  // via applyTool (inside ConfirmCardView).
  const handleDecision = (decision: {
    token: string;
    decision: "apply" | "decline";
  }) => {
    if (!conversationId || !connectionId) return;
    void sendDecision({
      conversationId,
      connectionId,
      model,
      token: decision.token,
      decision: decision.decision,
    });
  };

  // Change the permission mode locally, and persist it on the open
  // conversation (owner-scoped) when there is one.
  const onModeChange = (next: AiPermissionMode) => {
    setPermissionMode(next);
    const update = buildModeUpdate({
      conversationId,
      currentMode: permissionMode,
      nextMode: next,
    });
    if (update) void updateConversation.mutateAsync(update);
  };

  // The connection's defaultModel (first) followed by its allowlist.
  const modelOptions = useMemo(
    () =>
      buildModelOptions({
        defaultModel: selectedIntegration?.defaultModel,
        availableModels: selectedIntegration?.availableModels,
      }),
    [selectedIntegration],
  );

  const chatIsGone = loadId !== undefined && isObjectMissing(loadedRead);
  const examplePrompts = compact ? PANEL_EXAMPLE_PROMPTS : CHAT_EXAMPLE_PROMPTS;

  const chat = (
    <>
      {integrations.length > 0 ? (
        <ChatSettings
          compact={compact}
          connections={integrations.map((entry) => ({
            value: entry.connectionId,
            label: entry.name,
          }))}
          connectionId={connectionId}
          onConnectionChange={setConnectionId}
          models={modelOptions}
          model={model}
          onModelChange={setModel}
          permissionMode={permissionMode}
          onPermissionModeChange={onModeChange}
        />
      ) : null}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {integrationsQuery.state === "loading" ? (
          <LoadingSpinner />
        ) : integrationsQuery.state === "error" ? (
          <QueryErrorState
            error={integrationsQuery.error}
            onRetry={() => void integrationsQuery.refetch()}
            resource="the AI connections"
          />
        ) : integrationsQuery.state === "denied" ? (
          <EmptyState
            icon={<Sparkles className="h-8 w-8" />}
            title="The assistant is not available to you"
            description="Ask an administrator for access to the assistant."
          />
        ) : integrations.length === 0 ? (
          <EmptyState
            icon={<Sparkles className="h-8 w-8" />}
            title="The assistant needs an AI connection"
            description={
              canAddConnection
                ? "Connect an AI service such as OpenAI or Azure, or a model on your own server. Then the assistant is ready to use."
                : "Ask an administrator to connect an AI service. Then the assistant is ready to use."
            }
            actions={
              canAddConnection ? (
                <Button asChild>
                  <Link
                    to={resolveRoute(integrationRoutes.routes.connections, {
                      providerId: `ai.${OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID}`,
                    })}
                  >
                    Add an AI connection
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : chatIsGone ? (
          <EmptyState
            icon={<MessagesSquare className="h-8 w-8" />}
            title="This chat no longer exists"
            description="It was deleted. Start a new one, or open another chat."
            actions={
              <Button variant="secondary" onClick={() => void startNewConversation()}>
                New chat
              </Button>
            }
          />
        ) : loadId && loadedRead.state === "error" ? (
          <QueryErrorState
            error={loadedRead.error}
            onRetry={() => void loadedRead.refetch()}
            resource="the chat"
          />
        ) : loadId && loadedRead.state === "loading" ? (
          <LoadingSpinner />
        ) : messages.length === 0 ? (
          <EmptyState
            icon={<Sparkles className="h-8 w-8" />}
            title="Ask the assistant"
            description={
              compact
                ? "Ask about this page or have the assistant do a task for you. Pick a prompt to start; you can edit it before sending."
                : "Ask how Checkstack works or have it do a task for you. Pick a prompt to start; you can edit it before sending."
            }
            actions={
              <div className="flex flex-wrap justify-center gap-2">
                {examplePrompts.map((prompt) => (
                  <Button
                    key={prompt}
                    size="sm"
                    variant="secondary"
                    className="h-auto max-w-full whitespace-normal py-1.5 text-left"
                    onClick={() => setInput(prompt)}
                  >
                    {prompt}
                  </Button>
                ))}
              </div>
            }
          />
        ) : (
          messages.map((m) => (
            <ChatMessageRow
              key={m.id}
              message={m}
              toolTitles={toolTitles}
              onDecision={handleDecision}
              onAnswer={onAnswer}
              busy={streaming}
              compact={compact}
            />
          ))
        )}
        {error ? (
          <ChatErrorNotice
            error={error}
            canRetry={canRetry}
            onRetry={() => void retry().then(refreshAfterTurn)}
          />
        ) : interrupted ? (
          <ChatPausedNotice onResume={() => onAnswer(RESUME_PROMPT)} />
        ) : null}
        <div ref={bottomRef} />
      </div>

      <div className="space-y-2 border-t border-border p-2">
        {composerAccessory}
        {activeSkill ? (
          <SkillInUse skill={activeSkill} onStop={() => setSkillId(undefined)} />
        ) : null}
        <div className="flex gap-2">
          <Textarea
            className="min-w-0 flex-1 resize-none"
            rows={2}
            placeholder="Message the assistant..."
            aria-label="Message the assistant"
            value={input}
            disabled={streaming || integrations.length === 0}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void onSend();
              }
            }}
          />
          <div className="flex flex-col gap-2">
            <Button
              size="icon"
              onClick={() => void onSend()}
              disabled={streaming || !input.trim() || !connectionId}
              title="Send message"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </Button>
            {/* Skill picker lives WITH the composer (a per-message choice);
                opens a browsable catalog so each skill's description is
                visible BEFORE choosing. */}
            {chatSkills.length > 0 && (
              <Button
                variant="secondary"
                onClick={() => setSkillBrowserOpen(true)}
                aria-label="Choose a skill"
              >
                <Sparkles className="mr-1.5 h-4 w-4" />
                Skills
              </Button>
            )}
          </div>
        </div>
        {browserTimeZone ? (
          <p className="text-xs text-muted-foreground">
            Times you write mean {browserTimeZone} time.
          </p>
        ) : null}
        {skillsQuery.state === "error" ? (
          <QueryErrorState compact className="text-xs" error={skillsQuery.error} resource="the skills" onRetry={() => void skillsQuery.refetch()} />
        ) : null}
      </div>
    </>
  );

  const chatList = (
    <ChatList
      chats={conversations}
      archivedChats={archivedChats}
      loading={conversationsQuery.state === "loading"}
      loadError={chatsError}
      onReload={() => {
        void conversationsQuery.refetch();
        void archivedQuery.refetch();
      }}
      activeId={conversationId}
      onOpen={openConversation}
      onNew={() => void startNewConversation()}
      onDelete={(chat) => void requestDelete(chat)}
      onRestore={(chat) => restoreConversation.mutate({ id: chat.id })}
    />
  );
  const openChat = conversations.find((entry) => entry.id === (conversationId ?? loadId));

  // The panel, and the page below 1024 px: one line with the open chat, which
  // opens the list, so the chat itself starts at the top of the screen.
  const header = (
    <div className={cn("flex items-center gap-1 border-b border-border p-2", !compact && "lg:hidden")}>
      <Button
        variant="secondary"
        className="min-w-0 flex-1 justify-start"
        aria-haspopup="dialog"
        onClick={() => setListOpen(true)}
      >
        <MessagesSquare className="mr-2 h-4 w-4 shrink-0" aria-hidden />
        <span className="truncate">
          <span className="sr-only">Your chats. Open now: </span>
          {openChat ? chatTitle({ title: openChat.title }) : "New chat"}
        </span>
      </Button>
      <IconButton
        label="Start a new chat"
        icon={<Plus />}
        onClick={() => void startNewConversation()}
      />
    </div>
  );

  return (
    <>
      {compact ? (
        <div className="flex min-h-0 flex-1 flex-col bg-surface">
          {header}
          {chat}
        </div>
      ) : (
        // `flex-1 min-h-0` fills the fillHeight content area, so only the
        // message list scrolls - the page itself never does. The row may shrink
        // below its content, or the message box would leave a phone screen.
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <Card className="hidden min-h-0 flex-col overflow-hidden p-2 lg:flex">{chatList}</Card>
          <Card className="flex min-h-0 flex-col overflow-hidden">
            {header}
            {chat}
          </Card>
        </div>
      )}

      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Your chats</SheetTitle>
          </SheetHeader>
          <SheetBody className="flex min-h-0 flex-1 flex-col">{chatList}</SheetBody>
        </SheetContent>
      </Sheet>

      <SkillPicker
        open={skillBrowserOpen}
        onOpenChange={setSkillBrowserOpen}
        skills={chatSkills}
        skillId={skillId}
        onChoose={applySkill}
      />
    </>
  );
}
