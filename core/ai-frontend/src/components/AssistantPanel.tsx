import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { Maximize2, MapPin, X } from "lucide-react";
import {
  accessApiRef,
  usePageContext,
  useApi,
  type ShellRightPanelContext,
} from "@checkstack/frontend-api";
import { aiAccess, aiRoutes } from "@checkstack/ai-common";
import { resolveRoute } from "@checkstack/common";
import { Button, cn, focusRing } from "@checkstack/ui";
import {
  clearAssistantRequest,
  getPendingAssistantRequest,
  subscribeAssistantRequests,
} from "../lib/assistant-request";
import { AssistantConversation } from "./AssistantConversation";
import {
  PANEL_CONVERSATION_KEY,
  fullViewHref,
  pageContextLabel,
  toChatPageContext,
} from "../lib/page-context.logic";

/** The panel's conversation, remembered for the browser tab. */
function readPanelConversation(): string | undefined {
  try {
    return globalThis.sessionStorage?.getItem(PANEL_CONVERSATION_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function writePanelConversation(id: string | undefined): void {
  try {
    if (id) globalThis.sessionStorage?.setItem(PANEL_CONVERSATION_KEY, id);
    else globalThis.sessionStorage?.removeItem(PANEL_CONVERSATION_KEY);
  } catch {
    // Storage unavailable (private mode): the panel just starts fresh.
  }
}

/**
 * The Assistant right-hand panel (ShellRightPanelSlot, mod+J). A page-aware
 * conversation: every turn carries the current page (route, breadcrumb trail,
 * params and declared subjects) as `pageContext`, so "is anything wrong here?"
 * needs no ids. A chip above the composer names the page and lets the user
 * stop sending it. "Open full view" continues the same conversation at
 * `/assistant`.
 */
export function AssistantPanel({ onClose }: ShellRightPanelContext) {
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useAccess(aiAccess.chatUse);
  const page = usePageContext();
  const pendingRequest = useSyncExternalStore(
    subscribeAssistantRequests,
    getPendingAssistantRequest,
  );
  // The composer has the text once this render committed; free the slot.
  useEffect(() => {
    if (pendingRequest) clearAssistantRequest({ id: pendingRequest.id });
  }, [pendingRequest]);
  const [prefill, setPrefill] = useState(pendingRequest);
  if (pendingRequest && pendingRequest.id !== prefill?.id) {
    setPrefill(pendingRequest);
  }
  const [includePage, setIncludePage] = useState(true);
  const [initialConversationId] = useState(readPanelConversation);
  const [conversationId, setConversationId] = useState(initialConversationId);

  const pageContext = useMemo(
    () => toChatPageContext({ page, enabled: includePage }),
    [page, includePage],
  );
  const label = pageContextLabel({ page });
  const onConversationChange = useCallback((id: string | undefined) => {
    setConversationId(id);
    writePanelConversation(id);
  }, []);

  if (loading) return null;
  if (!allowed) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        You do not have access to the assistant.
      </p>
    );
  }

  const chip = includePage ? (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 truncate">
        Asking about <span className="text-foreground">{label}</span>
      </span>
      <button
        type="button"
        onClick={() => setIncludePage(false)}
        aria-label="Stop sending this page to the assistant"
        title="Stop sending this page to the assistant"
        className={cn(
          "ml-auto shrink-0 rounded p-0.5 hover:bg-surface-inset hover:text-foreground",
          focusRing,
        )}
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  ) : (
    <button
      type="button"
      onClick={() => setIncludePage(true)}
      className={cn(
        "flex items-center gap-1.5 rounded text-xs text-link hover:underline",
        focusRing,
      )}
    >
      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Include this page ({label})
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <AssistantConversation
        variant="panel"
        initialConversationId={initialConversationId}
        onConversationChange={onConversationChange}
        pageContext={pageContext}
        composerAccessory={chip}
        prefill={prefill}
      />
      <div className="flex shrink-0 justify-end border-t border-border bg-surface p-2">
        <Button asChild size="sm" variant="ghost" onClick={onClose}>
          <Link
            to={fullViewHref({
              base: resolveRoute(aiRoutes.routes.chat),
              conversationId,
            })}
          >
            <Maximize2 className="mr-1 h-3.5 w-3.5" aria-hidden />
            Open full view
          </Link>
        </Button>
      </div>
    </div>
  );
}
