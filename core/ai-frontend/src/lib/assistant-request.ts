import { sharedState } from "@checkstack/common";

/**
 * "Open the assistant with a prompt". The right-hand panel is opened by the
 * shell through the `?panel=assistant` URL param and mounts lazily, so a
 * request is parked in this tiny module-level store until the panel consumes
 * it into the composer. Pure, DOM-free logic so it is unit-tested directly.
 */

/** Id of the assistant panel (see `ShellRightPanelMetadata.id`). */
export const ASSISTANT_PANEL_ID = "assistant";
/** URL param naming the open shell panel. */
export const SHELL_PANEL_PARAM = "panel";

export interface AssistantContextBlock {
  /** Short label, e.g. "Current draft automation". */
  label: string;
  /** Machine-readable body, e.g. YAML. */
  content: string;
  /** Fence language, e.g. "yaml". */
  language?: string;
}

export interface AssistantRequest {
  /** What the user wants to ask or do. */
  prompt: string;
  /** Optional context appended to the prompt as labelled fenced blocks. */
  context?: AssistantContextBlock[];
}

export interface PendingAssistantRequest {
  /** Increases with every request so a consumer can tell a new one apart. */
  id: number;
  text: string;
}

/** The composer text for a request: the prompt, then each context block. */
export function buildAssistantPrompt({
  prompt,
  context = [],
}: AssistantRequest): string {
  const blocks = context
    .filter((block) => block.content.trim().length > 0)
    .map(
      (block) =>
        `${block.label}:\n\`\`\`${block.language ?? ""}\n${block.content.trimEnd()}\n\`\`\``,
    );
  return [prompt.trim(), ...blocks].join("\n\n");
}

/** One mailbox per tab: a plugin's copy parks a request the host's panel reads. */
const mailbox = sharedState({
  key: "ai-frontend.assistantRequest",
  create: (): {
    nextId: number;
    pending: PendingAssistantRequest | undefined;
    listeners: Set<() => void>;
  } => ({ nextId: 1, pending: undefined, listeners: new Set() }),
});

/** Park a request; returns it. */
export function queueAssistantRequest(
  request: AssistantRequest,
): PendingAssistantRequest {
  mailbox.pending = { id: mailbox.nextId++, text: buildAssistantPrompt(request) };
  for (const listener of mailbox.listeners) listener();
  return mailbox.pending;
}

export function getPendingAssistantRequest(): PendingAssistantRequest | undefined {
  return mailbox.pending;
}

/** Mark a request handled (no-op when a newer one replaced it). */
export function clearAssistantRequest({ id }: { id: number }): void {
  if (mailbox.pending?.id !== id) return;
  mailbox.pending = undefined;
  for (const listener of mailbox.listeners) listener();
}

export function subscribeAssistantRequests(listener: () => void): () => void {
  mailbox.listeners.add(listener);
  return () => mailbox.listeners.delete(listener);
}

/** Search params that open the assistant panel (keeps every other param). */
export function openAssistantParams({
  params,
}: {
  params: URLSearchParams;
}): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set(SHELL_PANEL_PARAM, ASSISTANT_PANEL_ID);
  return next;
}
