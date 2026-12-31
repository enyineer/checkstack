import { useState } from "react";
import { Archive, Plus } from "lucide-react";
import {
  QueryErrorState,
  Button,
  DeleteIconButton,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  RowButton,
  Skeleton,
  cn,
} from "@checkstack/ui";
import { chatTitle } from "../lib/chat-title.logic";

export interface ChatListEntry {
  id: string;
  title: string | null;
}

export interface ChatListProps {
  chats: ReadonlyArray<ChatListEntry>;
  /** Chats an older version archived; empty for everybody who never had any. */
  archivedChats: ReadonlyArray<ChatListEntry>;
  /** The chats are not read yet: the list is not called empty. */
  loading: boolean;
  /** The failed read of the chats (never an empty list). */
  loadError?: Error;
  onReload: () => void;
  activeId: string | undefined;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (chat: ChatListEntry) => void;
  onRestore: (chat: ChatListEntry) => void;
}

/** The chats of the signed-in person, newest first, with "New chat" on top. */
export function ChatList({
  chats,
  archivedChats,
  loading,
  loadError,
  onReload,
  activeId,
  onOpen,
  onNew,
  onDelete,
  onRestore,
}: ChatListProps) {
  const [archiveOpen, setArchiveOpen] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Button variant="secondary" className="w-full justify-start" onClick={onNew}>
        <Plus className="mr-2 h-4 w-4" aria-hidden />
        New chat
      </Button>
      {loadError ? (
        <QueryErrorState compact className="px-2" error={loadError} resource="your chats" onRetry={onReload} />
      ) : loading ? (
        <div className="flex flex-col gap-2 px-2" data-testid="chats-loading">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      ) : chats.length === 0 ? (
        <p className="px-2 text-sm text-muted-foreground">No chats yet.</p>
      ) : null}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {chats.map((chat) => (
          <li key={chat.id} className="group flex items-center gap-1">
            <RowButton
              selected={chat.id === activeId}
              onClick={() => onOpen(chat.id)}
              className={cn("min-w-0 flex-1 rounded px-2.5 py-2", chat.id === activeId && "font-medium")}
            >
              <span className="truncate" title={chatTitle({ title: chat.title })}>
                {chatTitle({ title: chat.title })}
              </span>
            </RowButton>
            <DeleteIconButton
              label={`Delete chat ${chatTitle({ title: chat.title })}`}
              size="sm"
              onClick={() => onDelete(chat)}
              className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
            />
          </li>
        ))}
      </ul>
      {archivedChats.length > 0 ? (
        <>
          <Button
            variant="ghost"
            className="w-full justify-start"
            onClick={() => setArchiveOpen(true)}
          >
            <Archive className="mr-2 h-4 w-4" aria-hidden />
            Archived chats ({archivedChats.length})
          </Button>
          <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Archived chats</DialogTitle>
                <DialogDescription>
                  An older version of Checkstack kept these chats when you deleted them. Restore a
                  chat to read it again, or delete it for good.
                </DialogDescription>
              </DialogHeader>
              <ul className="max-h-[60dvh] divide-y divide-border overflow-y-auto">
                {archivedChats.map((chat) => (
                  <li key={chat.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 basis-40 text-sm [overflow-wrap:anywhere]">
                      {chatTitle({ title: chat.title })}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Restore chat ${chatTitle({ title: chat.title })}`}
                      onClick={() => onRestore(chat)}
                    >
                      Restore
                    </Button>
                    <DeleteIconButton
                      label={`Delete chat ${chatTitle({ title: chat.title })}`}
                      onClick={() => onDelete(chat)}
                    />
                  </li>
                ))}
              </ul>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}
