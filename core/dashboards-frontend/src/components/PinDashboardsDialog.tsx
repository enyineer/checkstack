import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  DashboardsApi,
  HOME_MAX_PINS,
  dashboardsRoutes,
} from "@checkstack/dashboards-common";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  cn,
} from "@checkstack/ui";

/** What the picker says when it has nothing to offer. */
export function pickerEmptyText({
  search,
  total,
}: {
  search: string;
  total: number;
}): string {
  if (search.trim()) return `No dashboards match “${search.trim()}”.`;
  if (total === 0) return "There are no dashboards you can open yet.";
  return "Every dashboard you can open is already pinned.";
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
  const { data, isLoading } = client.listDashboards.useQuery({}, { enabled: open });
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const room = Math.max(0, HOME_MAX_PINS - pinnedIds.length);

  const candidates = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.dashboards ?? [])
      .filter((d) => !pinnedIds.includes(d.id))
      .filter(
        (d) =>
          !term ||
          d.title.toLowerCase().includes(term) ||
          d.tags.some((tag) => tag.toLowerCase().includes(term)),
      );
  }, [data, pinnedIds, search]);

  const close = (next: boolean) => {
    if (!next) {
      setPicked([]);
      setSearch("");
    }
    onOpenChange(next);
  };
  const toggle = (id: string) =>
    setPicked((current) =>
      current.includes(id)
        ? current.filter((candidate) => candidate !== id)
        : current.length < room
          ? [...current, id]
          : current,
    );

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search dashboards…"
          aria-label="Search dashboards"
        />
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {!isLoading && candidates.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {pickerEmptyText({
                search,
                total: data?.dashboards.length ?? 0,
              })}{" "}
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
          )}
          {candidates.map((d) => {
            const checked = picked.includes(d.id);
            return (
              <label
                key={d.id}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-3 rounded-md border bg-card px-3 py-2 text-sm",
                  checked ? "border-primary ring-1 ring-primary" : "border-border hover:border-border-strong",
                )}
              >
                <Checkbox
                  checked={checked}
                  disabled={!checked && picked.length >= room}
                  onCheckedChange={() => toggle(d.id)}
                  aria-label={d.title}
                />
                <span className="min-w-0 flex-1 truncate font-medium">{d.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {d.panelCount} {d.panelCount === 1 ? "panel" : "panels"}
                </span>
              </label>
            );
          })}
        </div>
        {room === 0 && (
          <p className="text-xs text-muted-foreground">
            You can pin up to {HOME_MAX_PINS} dashboards. Unpin one to add another.
          </p>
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
            {picked.length > 1 ? `Pin ${picked.length} dashboards` : "Pin dashboard"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
