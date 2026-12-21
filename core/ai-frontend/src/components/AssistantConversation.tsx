import { useEffect, useMemo, useRef, useState } from "react";
import {
  Card,
  CardContent,
  Button,
  Badge,
  Textarea,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  LoadingSpinner,
  QueryErrorState,
  EmptyState,
  MarkdownBlock,
  useConfirm,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  usePerformance,
  useInitOnceForKey,
  Spinner,
  cn,
} from "@checkstack/ui";
import { Link, useNavigate } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { integrationRoutes } from "@checkstack/integration-common";
import { inAppQueryLink } from "../in-app-link";
import {
  readyData,
  usePluginClient,
  useQueryClient,
} from "@checkstack/frontend-api";
import {
  AiApi,
  OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID,
  pluginMetadata,
  type AiPermissionMode,
  type ChatPageContext,
} from "@checkstack/ai-common";
import {
  Sparkles,
  Send,
  Plus,
  Trash,
  AlertCircle,
  RefreshCw,
  X,
  Copy,
  Check,
  Wrench,
} from "lucide-react";
import { useChatTurn } from "../lib/use-chat-turn";
import { ConfirmCardView } from "./ConfirmCardView";
import { AppliedCardView } from "./AppliedCardView";
import { QuestionCardView } from "./QuestionCardView";
import { buildModelOptions } from "../lib/model-options.logic";
import { decideNewChatAction } from "../lib/new-chat.logic";
import {
  PERMISSION_MODE_OPTIONS,
  deriveModeToggleValue,
  buildModeUpdate,
} from "../lib/mode-toggle.logic";
import type { ChatMessage, AssistantPart } from "../lib/chat-state";
import { collectToolNames, toolLabel } from "../lib/tool-title";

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
  "Draft an automation that pages on-call when the API health check fails",
] as const;

/** Seed prompts in the panel, where the current page is the subject. */
const PANEL_EXAMPLE_PROMPTS = [
  "What am I looking at?",
  "Is anything wrong here?",
  "What changed recently?",
] as const;

/**
 * A single tool-call status line, rendered at the point in the turn where the
 * model invoked the tool: a running spinner, a done check, or an error. The spin
 * is disabled on low-power devices (see performance rule) - it falls back to a
 * static wrench so the line is still legible without an infinite animation.
 */
function ToolStatusLine({
  part,
  label,
  isLowPower,
}: {
  part: Extract<AssistantPart, { kind: "tool" }>;
  /** The plugin-supplied tool title (or a neutral label), never the tool id. */
  label: string;
  isLowPower: boolean;
}) {
  const isError = part.status === "error";
  return (
    <div
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded border px-2 py-0.5 text-xs",
        isError
          ? "border-status-down/30 bg-surface text-status-down-text"
          : "border-border bg-surface-inset text-muted-foreground",
      )}
    >
      {part.status === "running" ? (
        isLowPower ? (
          <Wrench className="h-3 w-3 shrink-0" />
        ) : (
          <Spinner className="h-3 w-3 shrink-0" />
        )
      ) : isError ? (
        <AlertCircle className="h-3 w-3 shrink-0" />
      ) : (
        <Check className="h-3 w-3 shrink-0 text-status-ok" />
      )}
      {/* Raw tool id kept in the tooltip for operators who want it. */}
      <span className="font-medium" title={part.toolName}>
        {label}
      </span>
      {part.status === "running" ? <span>...</span> : null}
      {isError && part.errorText ? (
        <span className="min-w-0 truncate" title={part.errorText}>
          - {part.errorText}
        </span>
      ) : null}
    </div>
  );
}

/** One rendered message row: user bubble, or the assistant's ordered parts. */
function MessageRow({
  message,
  toolTitles,
  onDecision,
  onAnswer,
  busy,
  compact,
}: {
  message: ChatMessage;
  /** Tool name -> plugin-supplied title; `undefined` while it loads. */
  toolTitles: Readonly<Record<string, string>> | undefined;
  onDecision: (decision: {
    token: string;
    decision: "apply" | "decline";
  }) => void;
  /** Send the operator's answer to an `askOperator` question card. */
  onAnswer: (value: string) => void;
  /** A turn is streaming, so question-card chips are disabled. */
  busy: boolean;
  /** Narrow panel: bubbles may use more of the width. */
  compact: boolean;
}) {
  const { isLowPower } = usePerformance();
  const navigate = useNavigate();
  const maxWidth = compact ? "max-w-[92%]" : "max-w-[80%]";
  // Query-only links the assistant gives out (`?panel=tour&chapter=...` from the
  // welcome tour) open a panel beside the current page: follow them in the app
  // instead of reloading it.
  const followInAppLink = (event: React.MouseEvent<HTMLElement>): void => {
    const href = inAppQueryLink({ target: event.target });
    if (!href) return;
    event.preventDefault();
    void navigate(href);
  };
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div
          className={cn(
            maxWidth,
            "whitespace-pre-wrap rounded-md border border-border bg-surface-inset px-3 py-2 text-sm text-foreground",
          )}
        >
          {message.text}
        </div>
      </div>
    );
  }

  // Show a trailing "Thinking..." while the turn is still streaming and we are
  // waiting on the model's next output: before any part arrives, and in the gap
  // AFTER a tool call completes (or a card is proposed) while the model decides
  // what to do next. Not while text is streaming (the text is the progress) or
  // while a tool is still running (its own spinner shows that).
  const lastPart = message.parts.at(-1);
  const thinking =
    message.streaming &&
    (!lastPart ||
      lastPart.kind === "confirm" ||
      lastPart.kind === "applied" ||
      (lastPart.kind === "tool" && lastPart.status !== "running"));
  // A server-driven progress heartbeat: the step number climbs with each agent
  // round, so a slow-but-progressing turn reads as "Working... (step 3)".
  const stepCount = message.stepCount ?? 0;
  const thinkingLabel =
    stepCount > 0 ? `Working... (step ${stepCount})` : "Thinking...";

  return (
    <div className="flex justify-start gap-2">
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded border border-border bg-surface text-link">
        <Sparkles className="h-3.5 w-3.5" />
      </div>
      {/* clickable-ok: delegated handler for in-app links inside the rendered markdown; the links are the controls */}
      <div
        onClick={followInAppLink}
        className={cn(
          maxWidth,
          "min-w-0 space-y-2 rounded-md border border-border bg-surface px-3 py-2 text-sm",
        )}
      >
        {message.parts.map((part, index) => {
          if (part.kind === "text") {
            return part.text ? (
              <MarkdownBlock key={`text-${index}`} size="sm">
                {part.text}
              </MarkdownBlock>
            ) : null;
          }
          if (part.kind === "confirm") {
            return (
              <ConfirmCardView
                key={part.toolCallId || index}
                card={part.card}
                toolTitle={toolLabel({
                  toolName: part.card.toolName,
                  titles: toolTitles,
                })}
                onDecision={onDecision}
              />
            );
          }
          if (part.kind === "applied") {
            return (
              <AppliedCardView
                key={part.toolCallId || index}
                card={part.card}
                toolTitle={toolLabel({
                  toolName: part.card.toolName,
                  titles: toolTitles,
                })}
              />
            );
          }
          if (part.kind === "question") {
            return (
              <QuestionCardView
                key={part.toolCallId || index}
                card={part.card}
                onAnswer={onAnswer}
                disabled={busy}
              />
            );
          }
          return (
            <ToolStatusLine
              key={part.toolCallId || index}
              part={part}
              label={toolLabel({ toolName: part.toolName, titles: toolTitles })}
              isLowPower={isLowPower}
            />
          );
        })}
        {thinking ? (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {isLowPower ? null : <Spinner className="h-3 w-3 shrink-0" />}
            <span>{thinkingLabel}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface AssistantConversationProps {
  /**
   * `page`: the full view (conversation list beside the chat). `panel`: the
   * narrow right-hand panel (conversation list collapses into a header select).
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
  const queryClient = useQueryClient();
  const integrationsQuery = ai.listChatIntegrations.useGatedQuery();
  const conversationsQuery = ai.listConversations.useGatedQuery();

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
  // Transient "Copied" feedback for the error banner's copy button.
  const [copiedError, setCopiedError] = useState(false);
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
    clearError,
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
  // states before "The assistant needs an AI provider"; this feeds the pickers.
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
  const archiveConversation = ai.archiveConversation.useMutation();
  const confirm = useConfirm();
  const [loadId, setLoadId] = useState<string | undefined>(
    initialConversationId,
  );
  const loadedConversation = readyData(
    ai.getConversation.useGatedQuery(
      { id: loadId ?? "" },
      { enabled: Boolean(loadId), gcTime: 0 },
    ),
  );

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
  useInitOnceForKey(selectedIntegration, connectionId, (integration) => {
    setModel(integration.defaultModel);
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
  // The chat list is history, not a verdict; a failed load says so instead of
  // looking like "no chats yet".
  const conversationsError =
    conversationsQuery.state === "error" ? (
      <p className="px-2 py-1 text-xs text-muted-foreground">
        Your chats could not be loaded.{" "}
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0 text-xs"
          onClick={() => void conversationsQuery.refetch()}
        >
          Retry
        </Button>
      </p>
    ) : null;

  const startNewConversation = async () => {
    clearError();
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
    clearError();
    setLoadId(id);
  };

  // Soft-delete (archive) the confirmed conversation: the row + transcript are
  // retained server-side, the chat just disappears from the list. If the
  // archived chat was the open one, clear the view back to the empty state.
  // Delete = soft archive: the row is retained server-side for abuse
  // introspection but disappears from the list. Labeled "Delete".
  const requestDelete = async (target: { id: string; title: string | null }) => {
    const confirmed = await confirm({
      title: "Delete chat",
      description: `Delete "${
        target.title ?? "Untitled chat"
      }"? This removes it from your list.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!confirmed) return;
    await archiveConversation.mutateAsync({ id: target.id });
    if (target.id === conversationId) {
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
  useInitOnceForKey(
    loadedConversation,
    loadedConversation?.conversation.id,
    (result) => {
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
  );

  // The chat turn streams via a raw fetch (not an oRPC mutation), so it does
  // not auto-invalidate this plugin's queries. After a turn the backend may
  // have auto-titled the conversation, so refresh this plugin's queries. The
  // getConversation refetch is harmless: hydration seeds once per id.
  const refreshAfterTurn = () =>
    queryClient.invalidateQueries({
      queryKey: [[pluginMetadata.pluginId]],
    });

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

  // Copy the FULL error text (the provider's HTTP body) to the clipboard, even
  // though the banner only shows a one-line digest.
  const copyError = async () => {
    if (!error) return;
    try {
      await navigator.clipboard.writeText(error);
      setCopiedError(true);
      setTimeout(() => setCopiedError(false), 1500);
    } catch {
      // Clipboard API unavailable (non-secure context); silently no-op.
    }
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

  const triggerClass = compact ? "h-8 min-w-0 flex-1 text-xs" : undefined;
  const settingsRow = (
    <div
      className={cn(
        "flex items-center gap-2 border-b border-border p-2",
        compact && "flex-wrap",
      )}
    >
      <Select value={connectionId} onValueChange={setConnectionId}>
        <SelectTrigger
          className={triggerClass ?? "w-48"}
          aria-label="AI connection"
        >
          <SelectValue placeholder="AI connection" />
        </SelectTrigger>
        <SelectContent>
          {integrations.map((i) => (
            <SelectItem key={i.connectionId} value={i.connectionId}>
              {i.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={model} onValueChange={setModel}>
        <SelectTrigger className={triggerClass ?? "w-48"} aria-label="Model">
          <SelectValue placeholder="Model" />
        </SelectTrigger>
        <SelectContent>
          {modelOptions.map((m) => (
            <SelectItem key={m} value={m}>
              {m}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-xs text-muted-foreground">Changes:</span>
      {/* Approve surfaces a confirm card for changes; Auto applies
          non-destructive changes immediately. Destructive actions always
          require confirmation regardless of this setting. */}
      <Select
        value={permissionMode}
        onValueChange={(v) =>
          onModeChange(deriveModeToggleValue({ conversationMode: v }))
        }
      >
        <SelectTrigger
          className={triggerClass ?? "w-36"}
          aria-label="How changes are applied"
          title="Ask before changes: confirm each change. Apply changes automatically: apply non-destructive changes immediately. Deleting always needs confirmation."
        >
          <SelectValue placeholder="Mode" />
        </SelectTrigger>
        <SelectContent>
          {PERMISSION_MODE_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const examplePrompts = compact ? PANEL_EXAMPLE_PROMPTS : CHAT_EXAMPLE_PROMPTS;

  const chat = (
    <>
      {integrations.length > 0 || integrationsQuery.state !== "ready"
        ? settingsRow
        : undefined}
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {integrationsQuery.state === "loading" ? (
          <LoadingSpinner />
        ) : integrationsQuery.state === "error" ? (
          <QueryErrorState
            error={integrationsQuery.error}
            onRetry={() => void integrationsQuery.refetch()}
            resource="AI integrations"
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
            title="The assistant needs an AI provider"
            description="Connect an AI provider such as OpenAI, Azure or a model running on your own server, and the assistant is ready to use."
            actions={
              <Button asChild size="sm">
                <Link
                  to={resolveRoute(integrationRoutes.routes.connections, {
                    providerId: `ai.${OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID}`,
                  })}
                >
                  Connect an AI provider
                </Link>
              </Button>
            }
          />
        ) : messages.length === 0 ? (
          <EmptyState
            icon={<Sparkles className="h-8 w-8" />}
            title="Ask the assistant"
            description={
              compact
                ? "Ask about this page or have the assistant do a task for you. Pick a prompt to start; you can edit it before sending."
                : "Ask how Checkstack works or have it do a task for you. Pick a prompt to get started - you can edit it before sending."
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
            <MessageRow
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
        <div ref={bottomRef} />
      </div>

      {/* The server ended the turn on purpose because it is restarting (a
          rolling deploy). Not a failure: the answer so far is kept and the
          operator's message is saved, so offer to resume on the new server. */}
      {interrupted && !error ? (
        <div className="border-t border-border p-2">
          <Alert variant="info">
            <AlertIcon>
              <RefreshCw className="h-4 w-4" />
            </AlertIcon>
            <AlertContent className="min-w-0 flex-1">
              <AlertTitle>The server restarted</AlertTitle>
              <AlertDescription>
                The answer was paused. Your message is saved.
              </AlertDescription>
            </AlertContent>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <Button
                size="sm"
                variant="secondary"
                className="h-7 px-2"
                disabled={streaming}
                onClick={() => onAnswer(RESUME_PROMPT)}
              >
                Resume
              </Button>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={clearError}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </Alert>
        </div>
      ) : null}

      {/* Persistent error banner: a failed turn is never persisted server-side,
          so the in-bubble error would be wiped by the post-turn transcript
          refetch. This banner reads the durable hook `error` state instead. */}
      {error ? (
        <div className="border-t border-border p-2">
          <Alert variant="error">
            <AlertIcon>
              <AlertCircle className="h-4 w-4" />
            </AlertIcon>
            <AlertContent className="min-w-0 flex-1">
              <AlertTitle>The assistant could not respond</AlertTitle>
              <AlertDescription>
                <span className="block truncate" title={error}>
                  {error}
                </span>
              </AlertDescription>
            </AlertContent>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-2 text-destructive hover:text-destructive"
                onClick={() => void copyError()}
              >
                {copiedError ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedError ? "Copied" : "Copy"}
              </Button>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={clearError}
                className="text-destructive/70 hover:text-destructive"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </Alert>
        </div>
      ) : null}

      <div className="space-y-2 border-t border-border p-2">
        {composerAccessory}
        {/* Active-skill banner: names the skill and how it changes the
            assistant's behavior, so the system-prompt framing is never
            hidden. Clearable. */}
        {activeSkill && (
          <div className="flex items-start gap-2 rounded-md border border-border bg-surface-inset p-2 text-sm">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-link" />
            <div className="min-w-0 flex-1">
              <div className="font-medium">Skill active: {activeSkill.name}</div>
              <div className="text-muted-foreground">
                {activeSkill.description}
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0"
              title="Turn off this skill"
              aria-label="Turn off this skill"
              onClick={() => setSkillId(undefined)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        <div className="flex gap-2">
          <Textarea
            className="flex-1 resize-none"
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
                opens a browsable catalogue so each skill's description is
                visible BEFORE choosing. */}
            {chatSkills.length > 0 && (
              <Button
                variant="secondary"
                className={activeSkill ? "border-link text-link" : ""}
                onClick={() => setSkillBrowserOpen(true)}
                title={
                  activeSkill
                    ? `Skill active: ${activeSkill.name} - change or turn off`
                    : "Browse skills (reusable prompts) and apply one"
                }
                aria-label="Browse skills"
              >
                <Sparkles className="mr-1.5 h-4 w-4" />
                Skills
              </Button>
            )}
          </div>
        </div>
        {browserTimeZone ? (
          <p className="text-xs text-muted-foreground">
            Times you mention are read in your timezone ({browserTimeZone}).
          </p>
        ) : null}
        {skillsQuery.state === "error" ? (
          <p className="text-xs text-muted-foreground">
            Skills could not be loaded.
          </p>
        ) : null}
      </div>
    </>
  );

  const conversationHeader = compact ? (
    // Panel: the conversation list collapses into a header select.
    <div className="flex items-center gap-1 border-b border-border p-2">
      <Select
        value={conversationId ?? ""}
        onValueChange={(id) => id && openConversation(id)}
      >
        <SelectTrigger
          className="min-w-0 flex-1 text-xs"
          aria-label="Conversation"
        >
          <SelectValue placeholder="New conversation" />
        </SelectTrigger>
        <SelectContent>
          {conversations.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.title ?? "Untitled chat"}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        onClick={() => void startNewConversation()}
        title="New chat"
        aria-label="New chat"
      >
        <Plus className="h-4 w-4" />
      </Button>
      {conversationId ? (
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8"
          title="Delete chat"
          aria-label="Delete chat"
          onClick={() => {
            const current = conversations.find((c) => c.id === conversationId);
            void requestDelete({
              id: conversationId,
              title: current?.title ?? null,
            });
          }}
        >
          <Trash className="h-4 w-4" />
        </Button>
      ) : null}
    </div>
  ) : null;

  return (
    <>
      {compact ? (
        <div className="flex min-h-0 flex-1 flex-col bg-surface">
          {conversationHeader}
          {conversationsError}
          {chat}
        </div>
      ) : (
        // `flex-1 min-h-0` fills the fillHeight content area, so only the
        // message list scrolls - the page itself never does.
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-[260px_1fr]">
          <Card className="flex flex-col overflow-hidden">
            <CardContent className="flex flex-col gap-2 overflow-y-auto p-2">
              <Button
                size="sm"
                variant="secondary"
                className="w-full justify-start"
                onClick={() => void startNewConversation()}
              >
                <Plus className="mr-2 h-4 w-4" />
                New chat
              </Button>
              {conversationsError}
              {conversations.map((c) => {
                const active = c.id === conversationId;
                return (
                  <div
                    key={c.id}
                    className={cn(
                      "group relative flex items-center gap-1 rounded px-2.5 py-2 hover:bg-surface-inset",
                      active && "bg-surface-inset font-medium",
                    )}
                  >
                    {active ? (
                      <span
                        className="absolute inset-y-1 left-0 w-0.5 bg-link"
                        aria-hidden
                      />
                    ) : null}
                    <button
                      type="button"
                      onClick={() => openConversation(c.id)}
                      aria-current={active ? "true" : undefined}
                      className="flex-1 truncate text-left text-sm"
                    >
                      {c.title ?? "Untitled chat"}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete chat"
                      title="Delete"
                      onClick={() =>
                        void requestDelete({ id: c.id, title: c.title })
                      }
                      className="shrink-0 rounded p-1 text-muted-foreground opacity-0 hover:bg-surface-inset hover:text-destructive focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </CardContent>
          </Card>
          <Card className="flex flex-col overflow-hidden">{chat}</Card>
        </div>
      )}

      {/* Skill catalogue: browse every available chat skill WITH its
          description before choosing. */}
      <Dialog open={skillBrowserOpen} onOpenChange={setSkillBrowserOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Apply a skill</DialogTitle>
            <DialogDescription>
              A skill shapes how the assistant responds for this conversation.
              Pick one to apply its guidance; you can turn it off any time.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60dvh] space-y-2 overflow-y-auto">
            {activeSkill && (
              <Button
                variant="secondary"
                size="sm"
                className="w-full justify-start"
                onClick={() => applySkill()}
              >
                <X className="mr-2 h-4 w-4" />
                Turn off the active skill
              </Button>
            )}
            {chatSkills.map((skill) => {
              const isActive = skill.id === skillId;
              return (
                <button
                  key={skill.id}
                  type="button"
                  onClick={() => applySkill(skill.id)}
                  className={cn(
                    "flex w-full flex-col gap-1 rounded-md border border-border bg-surface p-3 text-left hover:border-link",
                    isActive && "border-link bg-surface-inset",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 shrink-0 text-link" />
                    <span className="font-medium">{skill.name}</span>
                    {isActive && (
                      <Badge variant="secondary" className="ml-auto">
                        Active
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {skill.description}
                  </p>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
