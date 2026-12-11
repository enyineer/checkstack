import { usePluginClient } from "@checkstack/frontend-api";
import { AiApi } from "@checkstack/ai-common";
import {
  Badge,
  Button,
  Toggle,
  EmptyState,
  LoadingSpinner,
  QueryErrorState,
  useConfirm,
  formatDate,
} from "@checkstack/ui";
import { Brain, Trash2 } from "lucide-react";

/**
 * Lists the saved AI memories the user can see and lets them delete one.
 *
 * Shared by the Memories settings page (no `systemId` -> all visible memories)
 * and the system-detail card (`systemId` -> that system's `system`-scoped
 * memories). Scoping + delete authority are enforced server-side; this is a thin
 * read/delete view. `deleteMemory` is an AiApi mutation, so it auto-invalidates
 * this plugin's queries on success and the list refetches without manual wiring.
 */
export function MemoryList({
  systemId,
  emptyTitle = "No memories yet",
  emptyDescription,
}: {
  systemId?: string;
  emptyTitle?: string;
  emptyDescription?: React.ReactNode;
}) {
  const ai = usePluginClient(AiApi);
  const read = ai.listMemories.useGatedQuery(
    systemId ? { systemId } : {},
  );
  const deleteMemory = ai.deleteMemory.useMutation();
  const setAlwaysInject = ai.setMemoryAlwaysInject.useMutation();
  const confirm = useConfirm();

  if (read.state === "loading") return <LoadingSpinner />;
  // A caller who may not read memories sees no list (never "No memories yet").
  if (read.state === "denied" || read.state === "idle") return null;
  if (read.state === "error") {
    return (
      <QueryErrorState
        error={read.error}
        onRetry={() => void read.refetch()}
        resource="memories"
      />
    );
  }

  const memories = read.data.memories;
  if (memories.length === 0) {
    return (
      <EmptyState
        icon={<Brain className="h-7 w-7" />}
        title={emptyTitle}
        description={
          emptyDescription ??
          "The assistant saves a memory when you state a durable preference or it learns a lasting fact. They show up here."
        }
      />
    );
  }

  const requestDelete = async (target: { id: string; recallHint: string }) => {
    const confirmed = await confirm({
      title: "Delete memory",
      description: `Delete "${target.recallHint}"? The assistant will no longer recall it.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMemory.mutate({ id: target.id });
  };

  return (
    <>
      <ul className="space-y-2">
        {memories.map((m) => (
          <li
            key={m.id}
            className="space-y-1 rounded-lg border border-border/70 bg-surface-inset p-[var(--d-pad)]"
          >
            {/* Title row spans the full width so the trash icon sits flush right. */}
            <div className="flex items-center gap-2">
              <Badge variant={m.scope === "system" ? "secondary" : "outline"}>
                {m.scope === "system" ? "System" : "Preference"}
              </Badge>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                {m.recallHint}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Delete memory"
                title="Delete memory"
                className="shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() =>
                  void requestDelete({ id: m.id, recallHint: m.recallHint })
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {m.content}
            </p>
            {/* Footer also spans full width, so "Always apply" aligns flush right
                with the trash icon above it (no gap). Items bottom-align so the
                "Saved" text sits on the same baseline as the taller toggle. */}
            <div className="flex items-end justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Saved {formatDate(m.savedAt)}
                {!systemId && m.scope === "system" && m.systemId
                  ? ` · system ${m.systemId}`
                  : null}
              </span>
              <span className="flex items-center gap-1.5">
                <span>Always apply</span>
                <Toggle
                  checked={m.alwaysInject}
                  disabled={setAlwaysInject.isPending}
                  aria-label="Always apply this memory"
                  onCheckedChange={(checked) =>
                    void setAlwaysInject.mutateAsync({
                      id: m.id,
                      alwaysInject: checked,
                    })
                  }
                />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
