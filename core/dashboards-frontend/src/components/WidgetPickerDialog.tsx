import React from "react";
import { Check, LayoutTemplate } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  cn,
} from "@checkstack/ui";
import type { DashboardWidget } from "../hooks/widgets";

/**
 * Pick a widget (a start-page section) to place on the dashboard. Widgets
 * already on the dashboard are marked but can be added again.
 */
export const WidgetPickerDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  widgets: ReadonlyMap<string, DashboardWidget>;
  placedWidgetIds: string[];
  onPick: (widgetId: string) => void;
}> = ({ open, onOpenChange, widgets, placedWidgetIds, onPick }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent size="lg">
      <DialogHeader>
        <DialogTitle>Add a widget</DialogTitle>
        <DialogDescription>
          Widgets are ready-made sections from the start page and your plugins. They load their own data.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-2 sm:grid-cols-2">
        {[...widgets.values()].map((widget) => {
          const Icon = widget.icon ?? LayoutTemplate;
          const placed = placedWidgetIds.includes(widget.id);
          return (
            <button
              key={widget.id}
              type="button"
              onClick={() => onPick(widget.id)}
              className={cn(
                "flex items-start gap-3 rounded-lg border border-border bg-card p-3 text-left hover:border-primary/60",
              )}
            >
              <span className="rounded-md bg-surface-inset p-1.5 text-foreground">
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  {widget.title}
                  {placed && (
                    <span className="inline-flex items-center gap-0.5 text-xs font-normal text-muted-foreground">
                      <Check className="h-3 w-3" />
                      on dashboard
                    </span>
                  )}
                </span>
                {widget.description && (
                  <span className="block text-xs text-muted-foreground">{widget.description}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </DialogContent>
  </Dialog>
);
