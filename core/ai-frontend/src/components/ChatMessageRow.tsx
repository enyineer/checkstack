import { useNavigate } from "react-router";
import { AlertCircle, Check, Sparkles, Wrench } from "lucide-react";
import { Badge, MarkdownBlock, Panel, Spinner, cn, usePerformance } from "@checkstack/ui";
import { inAppQueryLink } from "../in-app-link";
import { hasContent, type AssistantPart, type ChatMessage } from "../lib/chat-state";
import { toolLabel } from "../lib/tool-title";
import { AppliedCardView } from "./AppliedCardView";
import { ConfirmCardView } from "./ConfirmCardView";
import { QuestionCardView } from "./QuestionCardView";

/**
 * A single tool-call status line, rendered at the point in the turn where the
 * model invoked the tool: a running spinner, a done check, or an error. The spin
 * An error is shown in full, on as many lines as it needs. The spin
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
  if (part.status === "error") {
    return (
      <div className="flex items-start gap-1.5 text-xs [overflow-wrap:anywhere]">
        <AlertCircle className="mt-0.5 h-3 w-3 shrink-0 text-status-down-text" aria-hidden />
        <p className="min-w-0">
          <span className="font-medium">{label}</span>{" "}
          <span className="text-muted-foreground">
            did not work{part.errorText ? `: ${part.errorText}` : "."}
          </span>
        </p>
      </div>
    );
  }
  return (
    <Badge
      variant="outline"
      className="max-w-full gap-1.5 whitespace-normal px-2 py-0.5 font-normal text-muted-foreground"
    >
      {part.status === "running" ? (
        isLowPower ? (
          <Wrench className="h-3 w-3 shrink-0" />
        ) : (
          <Spinner className="h-3 w-3 shrink-0" />
        )
      ) : (
        <Check className="h-3 w-3 shrink-0 text-status-up-text" />
      )}
      <span className="font-medium">{label}</span>
      {part.status === "running" ? <span>...</span> : null}
    </Badge>
  );
}

/** One rendered message row: user bubble, or the assistant's ordered parts. */
export function ChatMessageRow({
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
        <Panel
          surface="inset"
          padding="none"
          className={cn(maxWidth, "whitespace-pre-wrap px-3 py-2 text-sm")}
        >
          {message.text}
        </Panel>
      </div>
    );
  }

  // A turn that failed before it said anything leaves no empty bubble behind.
  if (!hasContent({ message })) return null;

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
      <Panel
        padding="none"
        onClick={followInAppLink}
        className={cn(maxWidth, "min-w-0 space-y-2 px-3 py-2 text-sm")}
      >
        {message.parts.map((part, index) => {
          if (part.kind === "text") {
            return part.text ? (
              <MarkdownBlock key={`text-${index}`} size="sm" images="link">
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
      </Panel>
    </div>
  );
}
