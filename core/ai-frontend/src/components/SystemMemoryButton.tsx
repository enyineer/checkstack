import { useState } from "react";
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import { aiAccess } from "@checkstack/ai-common";
import {
  Button,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetBody,
} from "@checkstack/ui";
import { Brain } from "lucide-react";
import { MemoryList } from "./MemoryList";

export interface SystemMemoryButtonProps {
  /** Id of the system whose `system`-scoped memories to list. */
  systemId: string;
  /** Display name of the system, used in the sheet description. */
  systemName: string;
}

/**
 * The button of the "Assistant memory" card in a system's settings. The
 * owning domain plugin (catalog) draws the card with its title and mounts this
 * inside via `loadSystemMemoryButton`.
 * Clicking it opens a Sheet listing the `system`-scoped memories the assistant
 * has saved about THIS system. This replaces the old always-open card that ate
 * the whole sidebar.
 *
 * Reading memories requires the dedicated `ai.memory.read` rule (not just system
 * read), so the button hides entirely - and never fires `listMemories` - for
 * users who lack it. Delete / always-apply inside the sheet are server-enforced
 * (`ai.memory.manage`).
 */
export function SystemMemoryButton({
  systemId,
  systemName,
}: SystemMemoryButtonProps) {
  const accessApi = useApi(accessApiRef);
  const { allowed: canReadMemory } = accessApi.useAccess(aiAccess.memoryRead);
  const [open, setOpen] = useState(false);

  if (!canReadMemory) return null;

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Brain className="mr-2 h-4 w-4" aria-hidden />
        Show what the assistant remembers
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent size="lg">
          <SheetHeader>
            <SheetTitle>Assistant memory</SheetTitle>
            <SheetDescription>
              What the assistant has saved about {systemName}. Delete what is
              out of date, or choose what it always takes into account.
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <MemoryList
              systemId={systemId}
              emptyTitle="No memories for this system"
              emptyDescription="The assistant saves a memory here when it learns a lasting, non-obvious fact about this system."
            />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
