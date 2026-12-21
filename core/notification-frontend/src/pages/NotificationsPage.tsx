import { useState, useCallback, useMemo, useEffect } from "react";
import { Link } from "react-router";
import { Bell, Check, Trash, ChevronDown, ChevronUp } from "lucide-react";
import {
  PageLayout,
  Badge,
  Button,
  Card,
  cn,
  ListEmptyState,
  Skeleton,
  formatRelativeTime,
  Popover,
  PopoverContent,
  PopoverTrigger,
  DropdownMenuItem,
  MenuCloseContext,
  Markdown,
  KpiValue,
  StatusBadge,
  usePerformance,
  QueryBoundary,
  RowActionMenu,
  useIsMobile,
} from "@checkstack/ui";
import { readyData, usePluginClient, useQueryClient } from "@checkstack/frontend-api";
import { NotificationApi, notificationRoutes } from "@checkstack/notification-common";
import { countLabel, resolveRoute, type InferClient } from "@checkstack/common";
import { NotificationSubjects } from "../components/NotificationSubjects";
import {
  isThreadCollapsed,
  markThreadsRead,
  timelineTruncationNote,
} from "../components/threads.logic";
import { CollapsedGroupTimeline } from "../components/CollapsedGroupTimeline";
import { presentImportance } from "../components/notificationDisplay.logic";

/**
 * Cached output of the `notification.getNotificationThreads` query, derived
 * directly from the contract so a future change to the procedure's
 * output shape surfaces as a typecheck error in this file rather than
 * a runtime mismatch between the cache and the optimistic patch.
 */
type NotificationsQueryData = Awaited<
  ReturnType<InferClient<typeof NotificationApi>["getNotificationThreads"]>
>;

export const NotificationsPage = () => {
  const notificationClient = usePluginClient(NotificationApi);
  const queryClient = useQueryClient();
  const { isLowPower } = usePerformance();

  const isMobile = useIsMobile();
  const [filter, setFilter] = useState<"all" | "unread">("all");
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
  const [page, setPage] = useState(0);
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const pageSize = 20;

  // Query input — captured once so the loader and the optimistic
  // `markAsRead` patch agree on the exact query-key oRPC builds. Changes
  // to filter/page rebuild the memo, which rebuilds the key, which keeps
  // the optimistic write aimed at the cache entry the user is looking at.
  const notificationsQueryInput = useMemo(
    () => ({
      limit: pageSize,
      offset: page * pageSize,
      unreadOnly: filter === "unread",
    }),
    [page, pageSize, filter],
  );

  // Mirrors oRPC's `generateOperationKey([path], { type, input })` shape;
  // see `docs/frontend/optimistic-updates.md` for the contract.
  const notificationsQueryKey = useMemo(
    () =>
      [
        ["notification", "getNotificationThreads"],
        { input: notificationsQueryInput, type: "query" },
      ] as const,
    [notificationsQueryInput],
  );

  // Query: Fetch one page of inbox THREADS. Pagination runs over threads on
  // the server, so a thread's "+N updates" count and timeline are always whole.
  const notificationsQuery =
    notificationClient.getNotificationThreads.useGatedQuery(notificationsQueryInput);
  const { refetch } = notificationsQuery;

  // The list renders inside the QueryBoundary below (denied / error / empty
  // handled there); the header count and pager use the ready data only.
  const notificationsData = readyData(notificationsQuery);
  const threads = notificationsData?.items ?? [];
  const total = notificationsData?.total ?? 0;
  // How many conversations still have something unread: the same unit as
  // `total` (a "+3 updates" card counts once), so the two read together.
  // false-all-clear-safe: only decides whether "Mark all read" is enabled and what the count line says; a failed read leaves both as if unknown.
  const unreadQuery = notificationClient.getNotificationThreads.useGatedQuery({
    limit: 1,
    offset: 0,
    unreadOnly: true,
  });
  const unreadTotal = readyData(unreadQuery)?.total;

  // Deleting or reading the last card of a page can leave it empty while
  // earlier pages still exist: step back instead of showing an empty state.
  const pageEmpty = notificationsData !== undefined && notificationsData.items.length === 0;
  useEffect(() => {
    if (pageEmpty && page > 0) {
      setPage((p) => Math.max(0, p - 1));
    }
  }, [pageEmpty, page]);

  // Mutation: Mark as read — optimistic.
  //
  // High-frequency click; the perceived latency win matters. Four-step
  // pattern per `docs/frontend/optimistic-updates.md`:
  // 1. onMutate: cancel in-flight refetches, snapshot, patch.
  // 2. onError: roll back from the snapshot, surface a toast.
  // 3. onSettled: invalidate the exact key so the cache reconciles
  //    with server truth on both branches.
  // 4. No success toast — the row fades; that IS the feedback.
  const markAsReadMutation = notificationClient.markAsRead.useMutation({
    toast: { fail: "Failed to mark as read" },
    onMutate: async ({ threadKey }) => {
      await queryClient.cancelQueries({ queryKey: notificationsQueryKey });
      const previous =
        queryClient.getQueryData<NotificationsQueryData>(notificationsQueryKey);
      if (previous) {
        queryClient.setQueryData<NotificationsQueryData>(
          notificationsQueryKey,
          {
            ...previous,
            items: markThreadsRead({ items: previous.items, threadKey }),
          },
        );
      }
      return { previous };
    },
    onError: (_error, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(notificationsQueryKey, ctx.previous);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: notificationsQueryKey });
    },
  });

  // Mutation: Delete notification
  const deleteMutation = notificationClient.deleteNotificationThread.useMutation({
    toast: { ok: "Notification deleted", fail: "Failed to delete notification" },
    onSuccess: () => {
      void refetch();
    },
  });

  // Mutation: Mark all as read
  const markAllAsReadMutation = notificationClient.markAsRead.useMutation({
    toast: { ok: "All notifications marked as read", fail: "Failed to mark all as read" },
    onSuccess: () => {
      void refetch();
    },
  });

  const handleMarkThreadAsRead = (threadKey: string) => {
    markAsReadMutation.mutate({ threadKey });
  };

  const handleDeleteThread = (threadKey: string) => {
    deleteMutation.mutate({ threadKey });
  };

  const handleMarkAllAsRead = () => {
    markAllAsReadMutation.mutate({});
  };

  return (
    <PageLayout title="Notifications">
      <div className="space-y-4">
        {/* Number-led summary header: the page's one hero moment. Nothing to
            summarize on an empty inbox, so the empty state speaks alone. */}
        {!(notificationsData && total === 0 && filter === "all") && (
        <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border border-border bg-card p-[var(--d-pad)]">
          <div>
            <p className="leading-none">
              {/* No "0" for a count that could not be read. */}
              {notificationsData ? <KpiValue value={total} /> : <span aria-hidden>-</span>}{" "}
              <span className="text-xs text-muted-foreground">
                {filter === "unread"
                  ? "unread"
                  : unreadTotal === undefined
                    ? "notifications"
                    : `notifications, ${unreadTotal} unread`}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Popover
              open={filterDropdownOpen}
              onOpenChange={setFilterDropdownOpen}
            >
              <PopoverTrigger asChild>
                <Button variant="secondary" size="sm">
                  {filter === "all" ? "All" : "Unread"}{" "}
                  <ChevronDown className="h-4 w-4 ml-1" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-56 p-1">
                <MenuCloseContext.Provider
                  value={{
                    onClose: () => {
                      setFilterDropdownOpen(false);
                    },
                  }}
                >
                  <DropdownMenuItem
                    onClick={() => {
                      setFilter("all");
                      setPage(0);
                    }}
                  >
                    All notifications
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setFilter("unread");
                      setPage(0);
                    }}
                  >
                    Unread only
                  </DropdownMenuItem>
                </MenuCloseContext.Provider>
              </PopoverContent>
            </Popover>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleMarkAllAsRead}
              disabled={markAllAsReadMutation.isPending || unreadTotal === 0}
            >
              <Check className="h-4 w-4 mr-1" /> Mark all read
            </Button>
          </div>
        </div>
        )}

        {/* Notifications list */}
        <QueryBoundary
          query={notificationsQuery}
          resource="notifications"
          loading={
            <div className="space-y-2">
            {Array.from({ length: 3 }, (_, index) => (
              <Card key={index} className="p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-5 w-16 rounded" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                  <div className="flex items-center gap-1">
                    <Skeleton className="h-8 w-8" />
                    <Skeleton className="h-8 w-8" />
                  </div>
                </div>
              </Card>
            ))}
          </div>
          }
          isEmpty={(data) => data.items.length === 0}
          empty={
          <ListEmptyState
            resource="notifications"
            description={
              filter === "unread"
                ? "No unread notifications. Switch the filter to All to see earlier ones."
                : "No notifications yet. Follow a system, group or incident and what happens to it shows up here."
            }
            icon={<Bell className="h-10 w-10" />}
            actions={
              filter === "unread" ? undefined : (
                <Button variant="secondary" asChild>
                  <Link to={resolveRoute(notificationRoutes.routes.subscriptions)}>
                    See what you follow
                  </Link>
                </Button>
              )
            }
          />
          }
        >
          {() => (
          <div className="space-y-2">
            {threads.map((group) => {
              const notification = group.representative;
              const collapsed = isThreadCollapsed({ thread: group });
              const isExpanded = expandedGroups.has(group.key);
              const importance = presentImportance({
                importance: notification.importance,
              });
              return (
                <div key={group.key} className="group relative">
                  <Card
                    className={cn(
                      "relative overflow-hidden p-[var(--d-pad)] group-hover:border-border-strong",
                      !isLowPower && "transition-colors",
                      // Read rows recede to the inset surface so the eye
                      // lands on what still needs attention.
                      group.unreadCount === 0 && "bg-surface-inset",
                    )}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1.5">
                          <StatusBadge
                            size="sm"
                            status={importance.status}
                            label={importance.label}
                          />
                          <span className="text-xs text-muted-foreground">
                            {formatRelativeTime(notification.createdAt)}
                          </span>
                          {collapsed && (
                            <button
                              type="button"
                              onClick={() => toggleExpanded(group.key)}
                              aria-expanded={isExpanded}
                              aria-controls={`thread-history-${group.key}`}
                              aria-label="Update history"
                            >
                              <Badge
                                variant="secondary"
                                className="text-[10px] cursor-pointer hover:bg-accent"
                              >
                                +{countLabel({ count: group.count - 1, singular: "update" })}
                                {isExpanded ? (
                                  <ChevronUp className="ml-0.5 h-3 w-3" />
                                ) : (
                                  <ChevronDown className="ml-0.5 h-3 w-3" />
                                )}
                              </Badge>
                            </button>
                          )}
                        </div>
                        <h3
                          className={cn(
                            "text-sm font-semibold leading-snug",
                            group.unreadCount === 0
                              ? "text-muted-foreground"
                              : "text-foreground",
                          )}
                        >
                          {notification.title}
                        </h3>
                        <Markdown
                          size="sm"
                          className="text-muted-foreground mt-1"
                        >
                          {notification.body}
                        </Markdown>
                        {notification.subjects &&
                          notification.subjects.length > 0 && (
                            <NotificationSubjects
                              subjects={notification.subjects}
                              maxVisible={5}
                            />
                          )}
                        {notification.action && (
                          <div className="flex gap-2 mt-2">
                            <Link
                              to={notification.action.url}
                              className="text-sm font-medium text-link underline-offset-2 hover:underline"
                              onClick={() => {
                                if (group.unreadCount > 0) {
                                  handleMarkThreadAsRead(group.key);
                                }
                              }}
                            >
                              {notification.action.label}
                            </Link>
                          </div>
                        )}
                        {collapsed && isExpanded && (
                          <CollapsedGroupTimeline
                            id={`thread-history-${group.key}`}
                            notifications={group.notifications}
                            truncationNote={timelineTruncationNote({
                              thread: group,
                            })}
                            variant="page"
                          />
                        )}
                      </div>
                      {isMobile ? (
                        // Phone: one "..." menu instead of a red trash icon on every card.
                        <RowActionMenu
                          label="Notification actions"
                          items={[
                            ...(group.unreadCount > 0
                              ? [
                                  {
                                    label: "Mark as read",
                                    icon: Check,
                                    onClick: () => handleMarkThreadAsRead(group.key),
                                    disabled: markAsReadMutation.isPending,
                                  },
                                ]
                              : []),
                            {
                              label: "Delete",
                              icon: Trash,
                              tone: "destructive" as const,
                              onClick: () => handleDeleteThread(group.key),
                              disabled: deleteMutation.isPending,
                            },
                          ]}
                        />
                      ) : (
                      <div className="flex items-center gap-1 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                        {group.unreadCount > 0 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              // One request marks the whole thread read, so
                              // the badge clears in one shot even when the
                              // thread is longer than the timeline shows.
                              handleMarkThreadAsRead(group.key);
                            }}
                            disabled={markAsReadMutation.isPending}
                            title="Mark as read"
                            aria-label="Mark as read"
                          >
                            <Check className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            handleDeleteThread(group.key);
                          }}
                          disabled={deleteMutation.isPending}
                          title="Delete"
                          aria-label="Delete"
                          className="group/delete"
                        >
                          <Trash className="h-4 w-4 text-muted-foreground group-hover/delete:text-destructive" />
                        </Button>
                      </div>
                      )}
                    </div>
                  </Card>
                </div>
              );
            })}
          </div>
          )}
        </QueryBoundary>

        {/* Pagination */}
        {total > pageSize && (
          <div className="flex items-center justify-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page === 0}
              onClick={() => {
                setPage((p) => p - 1);
              }}
            >
              Previous
            </Button>
            <span className="text-sm text-muted-foreground">
              Page {page + 1} of {Math.ceil(total / pageSize)}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={(page + 1) * pageSize >= total}
              onClick={() => {
                setPage((p) => p + 1);
              }}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </PageLayout>
  );
};
