import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import { countLabel, resolveRoute } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  DashboardsApi,
  HOME_MAX_PINS,
  dashboardsRoutes,
} from "@checkstack/dashboards-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  QueryErrorState,
  ResourcePicker,
  useLocalResourceSource,
} from "@checkstack/ui";

/** What the dialog says when it has nothing to offer. */
export function pickerEmptyText({ total }: { total: number }): string {
  if (total === 0) return "There are no dashboards you can open yet.";
  return "Every dashboard you can open is already pinned.";
}

/**
 * The picked ids after a picker change: a pick beyond the `room` left on Home
 * is dropped, the order of picking is kept.
 */
export function capPicked({
  next,
  room,
}: {
  next: string | readonly string[] | undefined;
  room: number;
}): string[] {
  const ids = next === undefined ? [] : typeof next === "string" ? [next] : [...next];
  return ids.slice(0, room);
}

/** The picker label of a dashboard: its title, plus its tags for search. */
export function dashboardPickerName({
  title,
  tags,
}: {
  title: string;
  tags: readonly string[];
}): string {
  return tags.length > 0 ? `${title} (${tags.join(", ")})` : title;
}

/**
 * Pick dashboards to pin: every dashboard the caller can open, searchable,
 * several at once. Dashboards already pinned are left out; `room` caps how
 * many more fit.
 */
export const PinDashboardsDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** Already pinned: not offered again. */
  pinnedIds: readonly string[];
  pending?: boolean;
  /** Called with the picked ids, in the order they were picked. */
  onPick: (ids: string[]) => Promise<void> | void;
}> = ({ open, onOpenChange, title, description, pinnedIds, pending, onPick }) => {
  const client = usePluginClient(DashboardsApi);
  const read = client.listDashboards.useGatedQuery({}, { enabled: open });
  // Picker options; the empty text below is shown only for a READY list.
  const data = readyData(read);
  const [picked, setPicked] = useState<string[]>([]);
  const room = Math.max(0, HOME_MAX_PINS - pinnedIds.length);

  const candidates = useMemo(
    () =>
      (data?.dashboards ?? [])
        .filter((d) => !pinnedIds.includes(d.id))
        .map((d) => ({ id: d.id, name: dashboardPickerName(d) })),
    [data, pinnedIds],
  );
  const source = useLocalResourceSource({ items: candidates });

  const close = (next: boolean) => {
    if (!next) setPicked([]);
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {read.state === "error" ? (
          <QueryErrorState
            error={read.error}
            onRetry={() => void read.refetch()}
            resource="dashboards"
          />
        ) : read.state === "ready" && candidates.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {pickerEmptyText({ total: data?.dashboards.length ?? 0 })}{" "}
            {(data?.dashboards.length ?? 0) === 0 && (
              <Link
                className="text-primary underline-offset-4 hover:underline"
                to={resolveRoute(dashboardsRoutes.routes.list)}
                onClick={() => close(false)}
              >
                Open dashboards
              </Link>
            )}
          </p>
        ) : (
          <ResourcePicker
            multiple
            noun="dashboard"
            aria-label="Dashboards to pin"
            placeholder="Search dashboards…"
            value={picked}
            onChange={(next) => setPicked(capPicked({ next, room }))}
            disabled={room === 0}
            search={source.search}
            resolveSelected={source.resolveSelected}
          />
        )}
        {room === 0 ? (
          <p className="text-xs text-muted-foreground">
            You can pin up to {HOME_MAX_PINS} dashboards. Unpin one to add another.
          </p>
        ) : (
          picked.length >= room && (
            <p className="text-xs text-muted-foreground">
              Home has room for {room} more {room === 1 ? "dashboard" : "dashboards"}.
            </p>
          )
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            disabled={picked.length === 0 || pending}
            onClick={() => {
              // A failed save keeps the dialog open (the mutation toasts it).
              void Promise.resolve(onPick(picked)).then(
                () => close(false),
                () => {},
              );
            }}
          >
            {picked.length > 1 ? `Pin ${countLabel({ count: picked.length, singular: "dashboard" })}` : "Pin dashboard"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
