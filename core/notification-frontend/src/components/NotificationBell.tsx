import { useState, useCallback, type ReactNode } from "react";
import { Link } from "react-router";
import { Bell, CheckCheck, ChevronDown, ChevronUp } from "lucide-react";
import { tourAnchor } from "@checkstack/tips-frontend";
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
  QueryErrorState,
  Spinner,
  linkClass,
  SectionCardAction,
} from "@checkstack/ui";
import { useApi, usePluginClient } from "@checkstack/frontend-api";
import { countLabel, resolveRoute } from "@checkstack/common";
import {
  NotificationApi,
  notificationRoutes,
  type NotificationThread,
} from "@checkstack/notification-common";
import { NotificationSubjects } from "./NotificationSubjects";
import { NotificationTimes } from "./NotificationTimes";
import { CollapsedGroupTimeline } from "./CollapsedGroupTimeline";
import { isThreadCollapsed, timelineTruncationNote } from "./threads.logic";
import { presentImportance } from "./notificationDisplay.logic";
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
  const unreadRead = notificationClient.getUnreadCount.useGatedQuery(undefined, {
    enabled: !!session,
    staleTime: 30_000,
  });

  const threadsRead =
    notificationClient.getNotificationThreads.useGatedQuery(
      // Threads, not raw rows: five related updates are ONE card, so the
      // badge (counted per thread) and this list always agree.
      { limit: 5, offset: 0, unreadOnly: true },
      {
        enabled: !!session && isOpen,
        staleTime: 30_000,
      },
    );

  const markAsReadMutation = notificationClient.markAsRead.useMutation();

  // A failed count shows the bell without a badge, never "0 unread".
  const unreadCount = unreadRead.state === "ready" ? unreadRead.data.count : 0;
  const unreadUnknown = unreadRead.state === "error";

  const handleMarkAllAsRead = async () => {
    await withToast(toast, markAsReadMutation.mutateAsync({}), {
      fail: "Could not mark all as read",
    });
  };

  const handleClose = useCallback(() => {
    setIsOpen(false);
  }, []);

  // No bell for a caller who may not read their notifications.
  if (isAuthLoading || !session || unreadRead.state === "denied") {
    return;
  }

  // Only the badge query gates the trigger. Gating on the list query too would
  // swap the trigger for a bare button the moment the popover opens (the list
  // query only starts then), unmounting the popover that was just opened.
  if (unreadRead.state === "loading" || unreadRead.state === "idle") {
    return (
      <Button
        variant="ghost"
        size="icon"
        className="relative"
        aria-label="Notifications"
        {...tourAnchor("notification.bell")}
        disabled
      >
        <Bell className="h-5 w-5" />
      </Button>
    );
  }

  const trigger = (
    <Button
      variant="ghost"
      size="icon"
      className="relative group"
      {...tourAnchor("notification.bell")}
      aria-label={
        unreadUnknown
          ? "Notifications, unread count unavailable"
          : unreadCount > 0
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
          "flex flex-col items-start gap-1 px-3 py-2 hover:bg-hover",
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
        </div>
        <NotificationTimes details={notification.details} className="text-xs" />
        <div className="text-xs text-muted-foreground line-clamp-2">
          {stripMarkdown(notification.body)}
        </div>
        {notification.subjects && notification.subjects.length > 0 && (
          <NotificationSubjects subjects={notification.subjects} />
        )}
        {(notification.action || collapsed) && (
          // The "+N updates" chip sits on this meta line, so it never cuts the title.
          <div className="mt-1 flex items-center gap-2">
            {notification.action && (
              <Link
                to={notification.action.url}
                className={cn(linkClass, "text-xs")}
                onClick={(e: React.MouseEvent) => {
                  e.stopPropagation();
                }}
              >
                {notification.action.label}
              </Link>
            )}
        {collapsed && (
            <Button
              variant="secondary"
              size="sm"
              className="h-5 shrink-0 gap-0.5 px-1.5 text-xs"
              onClick={(e: React.MouseEvent) => {
                e.stopPropagation();
                toggleExpanded(group.key);
              }}
              aria-expanded={isExpanded}
              aria-controls={`bell-thread-history-${group.key}`}
              aria-label="Update history"
            >
              +{countLabel({ count: group.count - 1, singular: "update" })}
              {isExpanded ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </Button>
          )}
          </div>
        )}
        {collapsed && isExpanded && (
          <CollapsedGroupTimeline
            id={`bell-thread-history-${group.key}`}
            notifications={group.notifications}
            truncationNote={timelineTruncationNote({ thread: group })}
          />
        )}
      </div>
    );
  };

  const list =
    threadsRead.state === "error" ? (
      <div className="p-3">
        <QueryErrorState
          error={threadsRead.error}
          resource="notifications"
          onRetry={() => void threadsRead.refetch()}
        />
      </div>
    ) : threadsRead.state === "denied" ? null : threadsRead.state === "loading" ||
      threadsRead.state === "idle" ? (
      <div className="flex justify-center px-3 py-6">
        <Spinner label="Loading notifications..." />
      </div>
    ) : threadsRead.data.items.length === 0 ? (
      <div className="px-3 py-6 text-center text-sm text-muted-foreground">
        No unread notifications
      </div>
    ) : (
      <>
        {threadsRead.data.items.map((g) => renderItem(g))}
        {threadsRead.data.total > threadsRead.data.items.length && (
          <div className="px-3 py-2 text-center text-xs text-muted-foreground">
            {threadsRead.data.total - threadsRead.data.items.length} more unread
          </div>
        )}
      </>
    );

  const footer = (
    <div className="flex justify-center px-3 py-2">
      <SectionCardAction
        to={resolveRoute(notificationRoutes.routes.home)}
        onClick={handleClose}
      >
        View all notifications
      </SectionCardAction>
    </div>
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
