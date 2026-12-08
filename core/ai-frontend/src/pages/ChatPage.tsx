import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { Sparkles } from "lucide-react";
import { PageLayout } from "@checkstack/ui";
import { AssistantConversation } from "../components/AssistantConversation";

/** Search param naming the conversation the full view opens on. */
const CONVERSATION_PARAM = "conversation";

/**
 * The assistant's full view (`/assistant`): the same conversation as the
 * Assistant right-hand panel, with the conversation list beside it. Opens on
 * `?conversation=<id>` (the panel's "Open full view" link) and keeps the param
 * in step with the open conversation so the URL can be shared or reloaded.
 */
export function ChatPage() {
  const [params, setParams] = useSearchParams();
  const initialConversationId = params.get(CONVERSATION_PARAM) ?? undefined;
  const onConversationChange = useCallback(
    (id: string | undefined) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (id) next.set(CONVERSATION_PARAM, id);
          else next.delete(CONVERSATION_PARAM);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return (
    <PageLayout
      title="Assistant"
      subtitle="Chat with Checkstack's built-in assistant. It can read incidents, health checks and anomalies, and propose changes for you to confirm."
      icon={Sparkles}
      fillHeight
    >
      <AssistantConversation
        variant="page"
        initialConversationId={initialConversationId}
        onConversationChange={onConversationChange}
      />
    </PageLayout>
  );
}
