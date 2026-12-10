import { useState, useCallback, type ReactNode } from "react";
import { Link } from "react-router";
import { Bell, CheckCheck } from "lucide-react";
import {
  Badge,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetHeader,
  SheetTitle,
  Button,
  stripMarkdown,
  useToast,
  withToast,
  useIsMobile,
  usePerformance,
  cn,
  StatusGlyph,
} from "@checkstack/ui";
import { useApi, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  NotificationApi,
  notificationRoutes,
  type NotificationThread,
} from "@checkstack/notification-common";
import { NotificationSubjects } from "./NotificationSubjects";
import { CollapsedGroupTimeline } from "./CollapsedGroupTimeline";
import { isThreadCollapsed, timelineTruncationNote } from "./threads.logic";
import { presentImportance } from "./notificationDisplay.logic";
import { ChevronDown, ChevronUp } from "lucide-react";
import { authApiRef } from "@checkstack/auth-frontend/api";

export const NotificationBell = () => {
  const { isLowPower } = usePerformance();
  const authApi = useApi(authApiRef);
  const { data: session, isPending: isAuthLoading } = authApi.useSession();
  const notificationClient = usePluginClient(NotificationApi);
  const toast = useToast();
  const isMobile = useIsMobile();

  const [isOpen, setIsOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () => new Set(),
  );

  const toggleExpanded = useCallback((key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  // Realtime updates arrive via SignalAutoInvalidator on `[["notification"]]`,
  // so both queries stay fresh without per-component signal handlers.
  const { data: unreadData, isLoading: unreadLoading } =
    notificationClient.getUnreadCount.useQuery(undefined, {
      enabled: !!session,
      staleTime: 30_000,
    });

  const { data: notificationsData, isLoading: notificationsLoading } =
    notificationClient.getNotificationThreads.useQuery(
      // Threads, not raw rows: five related updates are ONE card, so the
      // badge (counted per thread) and this list always agree.
      { limit: 5, offset: 0, unreadOnly: true },
      {
        enabled: !!session && isOpen,
        staleTime: 30_000,
      },
    );

  const markAsReadMutation = notificationClient.markAsRead.useMutation();

  const unreadCount = unreadData?.count ?? 0;
  const recentThreads = notificationsData?.items ?? [];
  const totalUnreadThreads = notificationsData?.total ?? 0;

  const handleMarkAllAsRead = async () => {
    await withToast(toast, markAsReadMutation.mutateAsync({}), {
      fail: "Failed to mark all as read",
    });
  };

  const handleClose = useCallback(() => {
    setIsOpen(false);
  }, []);

  if (isAuthLoading || !session) {
    return;
  }

  // Only the badge query gates the trigger. Gating on the list query too would
  // swap the trigger for a bare button the moment the popover opens (the list
  // query only starts then), unmounting the popover that was just opened.
  if (unreadLoading) {
    return (
      <Button variant="ghost" size="icon" className="relative" disabled>
        <Bell className="h-5 w-5" />
      </Button>
    );
  }

  const trigger = (
    <Button
      variant="ghost"
      size="icon"
      className="relative group"
      aria-label={
        unreadCount > 0
          ? `Notifications, ${unreadCount} unread`
          : "Notifications"
      }
    >
      <Bell
        className={cn(
          "h-5 w-5",
          !isLowPower && "transition-transform group-hover:scale-110",
        )}
      />
      {unreadCount > 0 && (
        <span className="absolute -top-1 -right-1 flex h-5 min-w-[20px] items-center justify-center">
          <Badge
            variant="destructive"
            className="relative h-5 min-w-[20px] flex items-center justify-center p-0 text-xs font-bold"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </Badge>
        </span>
      )}
    </Button>
  );

  const headerActions =
    unreadCount > 0 ? (
      <Button
        variant="ghost"
        size="sm"
        className="h-7 text-xs"
        onClick={() => {
          void handleMarkAllAsRead();
        }}
      >
        <CheckCheck className="h-3 w-3 mr-1" />
        Mark all read
      </Button>
    ) : undefined;

  const renderItem = (group: NotificationThread): ReactNode => {
    const notification = group.representative;
    const collapsed = isThreadCollapsed({ thread: group });
    const isExpanded = expandedGroups.has(group.key);
    const importance = presentImportance({
      importance: notification.importance,
    });
    return (
      <div
        key={group.key}
        className={cn(
          "flex flex-col items-start gap-1 px-3 py-2 hover:bg-accent",
          !isLowPower && "transition-colors",
        )}
      >
        <div className="flex items-center gap-2 w-full">
          {importance.status !== "neutral" && (
            <StatusGlyph
              status={importance.status}
              size={8}
              label={importance.label}
            />
          )}
          <div className="font-medium text-sm flex-1 truncate text-foreground">
            {notification.title}
          </div>
          {collapsed && (
            <button
              type="button"
              className="inline-flex items-center gap-0.5 shrink-0"
              onClick={(e: React.MouseEvent) => {
                e.stopPropagation();
                toggleExpanded(group.key);
              }}
              aria-label={
                isExpanded
                  ? "Collapse update history"
                  : "Show update history"
              }
            >
              <Badge
                variant="secondary"
                className="text-[10px] h-5 cursor-pointer hover:bg-accent"
              >
                +{group.count - 1} updates
                {isExpanded ? (
                  <ChevronUp className="ml-0.5 h-3 w-3" />
                ) : (
                  <ChevronDown className="ml-0.5 h-3 w-3" />
                )}
              </Badge>
            </button>
          )}
        </div>
        <div className="text-xs text-muted-foreground line-clamp-2">
          {stripMarkdown(notification.body)}
        </div>
        {notification.subjects && notification.subjects.length > 0 && (
          <NotificationSubjects subjects={notification.subjects} />
        )}
        {notification.action && (
          <div className="flex gap-2 mt-1">
            <Link
              to={notification.action.url}
              className="text-xs text-primary hover:underline"
              onClick={(e: React.MouseEvent) => {
                e.stopPropagation();
              }}
            >
              {notification.action.label}
            </Link>
          </div>
        )}
        {collapsed && isExpanded && (
          <CollapsedGroupTimeline
            notifications={group.notifications}
            truncationNote={timelineTruncationNote({ thread: group })}
          />
        )}
      </div>
    );
  };

  const list = notificationsLoading ? (
    <div
      className="px-3 py-6 text-center text-sm text-muted-foreground"
      role="status"
    >
      Loading notifications...
    </div>
  ) : recentThreads.length === 0 ? (
    <div className="px-3 py-6 text-center text-sm text-muted-foreground">
      No unread notifications
    </div>
  ) : (
    <>
      {recentThreads.map((g) => renderItem(g))}
      {totalUnreadThreads > recentThreads.length && (
        <div className="px-3 py-2 text-center text-xs text-muted-foreground">
          {totalUnreadThreads - recentThreads.length} more unread
        </div>
      )}
    </>
  );

  const footer = (
    <Link
      to={resolveRoute(notificationRoutes.routes.home)}
      className="block w-full text-center text-sm text-primary hover:bg-accent transition-colors px-3 py-2"
      onClick={handleClose}
    >
      View all notifications
    </Link>
  );

  if (isMobile) {
    return (
      <Sheet open={isOpen} onOpenChange={setIsOpen}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetContent
          size="full"
          className="flex flex-col p-0"
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <SheetHeader className="flex flex-row items-center justify-between gap-2 px-4 py-3 border-b border-border space-y-0">
            <SheetTitle className="text-base">Notifications</SheetTitle>
            <div className="pr-8">{headerActions}</div>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto">{list}</div>
          <div className="border-t border-border">{footer}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        className="w-80 p-0"
        align="end"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <div className="flex items-center justify-between px-3 py-2 border-b border-border">
          <span className="font-semibold text-sm">Notifications</span>
          {headerActions}
        </div>
        <div className="max-h-[400px] overflow-y-auto">{list}</div>
        <div className="border-t border-border">{footer}</div>
      </PopoverContent>
    </Popover>
  );
};
