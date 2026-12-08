import { Link } from "react-router";
import { Sparkles } from "lucide-react";
import {
  accessApiRef,
  usePageContext,
  useApi,
  type ShellRightPanelContext,
} from "@checkstack/frontend-api";
import { aiAccess, aiRoutes } from "@checkstack/ai-common";
import { resolveRoute } from "@checkstack/common";
import { Button } from "@checkstack/ui";

/**
 * The Assistant right-hand panel (ShellRightPanelSlot). For now a
 * placeholder that names the current page and opens the full assistant; the
 * page-aware chat lands in a later step.
 */
export function AssistantPanel({ onClose }: ShellRightPanelContext) {
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useAccess(aiAccess.chatUse);
  const page = usePageContext();
  const current = page.trail.at(-1);

  if (loading) return null;
  if (!allowed) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        You do not have access to the assistant.
      </p>
    );
  }
  return (
    <div className="space-y-4 p-4 text-sm">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 h-4 w-4 text-link" aria-hidden />
        <p className="text-muted-foreground">
          {current
            ? `The assistant will soon answer questions about ${current} right here.`
            : "The assistant will soon answer questions about this page right here."}
        </p>
      </div>
      <Button asChild size="sm" onClick={onClose}>
        <Link to={resolveRoute(aiRoutes.routes.chat)}>Open the assistant</Link>
      </Button>
    </div>
  );
}
