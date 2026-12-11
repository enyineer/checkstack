import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { DashboardsApi, type DashboardSummary } from "@checkstack/dashboards-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@checkstack/ui";
import { addPins, canAddPins, movePin, removePin } from "../lib/home-pins";
import { PinDashboardsDialog } from "./PinDashboardsDialog";

/**
 * Edit the organization's default pins: what everyone who has not pinned
 * their own dashboards sees on Home. Edits a draft; Save replaces the list.
 */
export const GlobalPinsDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The current default pins (readable ones), in order. */
  current: readonly DashboardSummary[];
  pending: boolean;
  onSave: (ids: string[]) => Promise<void>;
}> = ({ open, onOpenChange, current, pending, onSave }) => {
  const client = usePluginClient(DashboardsApi);
  // Only names the pinned ids (falls back to "Dashboard").
  const data = readyData(
    client.listDashboards.useGatedQuery({}, { enabled: open }),
  );
  const [draft, setDraft] = useState<string[] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const ids = draft ?? current.map((d) => d.id);
  const titles = useMemo(() => {
    const byId = new Map<string, string>();
    for (const d of [...current, ...(data?.dashboards ?? [])]) byId.set(d.id, d.title);
    return byId;
  }, [current, data]);
  const dirty = draft !== null && draft.join("|") !== current.map((d) => d.id).join("|");

  const close = (next: boolean) => {
    if (!next) setDraft(null);
    onOpenChange(next);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Pin dashboards for everyone</DialogTitle>
            <DialogDescription>
              Everyone who has not pinned their own dashboards sees these on Home, below
              what needs attention, in this order.
            </DialogDescription>
          </DialogHeader>
          {ids.length === 0 ? (
            <p className="rounded-md border border-dashed border-border bg-card py-6 text-center text-sm text-muted-foreground">
              Nothing is pinned for everyone. Home shows no dashboard by default.
            </p>
          ) : (
            <ol className="space-y-1">
              {ids.map((id, index) => (
                <li
                  key={id}
                  className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {titles.get(id) ?? "Dashboard"}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Move up"
                    disabled={index === 0}
                    onClick={() => setDraft(movePin({ ids, id, delta: -1 }))}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Move down"
                    disabled={index === ids.length - 1}
                    onClick={() => setDraft(movePin({ ids, id, delta: 1 }))}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove"
                    onClick={() => setDraft(removePin({ ids, id }))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ol>
          )}
          <div>
            <Button
              variant="secondary"
              size="sm"
              className="gap-1.5"
              disabled={!canAddPins({ ids })}
              onClick={() => setPickerOpen(true)}
            >
              <Plus className="h-4 w-4" />
              Add dashboards
            </Button>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button
              disabled={!dirty || pending}
              onClick={() => {
                void onSave(ids).then(
                  () => close(false),
                  () => {},
                );
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PinDashboardsDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title="Add dashboards for everyone"
        description="Pick the dashboards to add. Save the list to apply it."
        pinnedIds={ids}
        onPick={(picked) => setDraft(addPins({ ids, add: picked }))}
      />
    </>
  );
};
