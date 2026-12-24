import React from "react";
import { Check, LayoutTemplate } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  OptionCard,
  OptionCardGroup,
} from "@checkstack/ui";
import type { DashboardWidget } from "../hooks/widgets";

/**
 * Pick a ready-made panel (a widget, in code) to place on the dashboard. Those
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
        <DialogTitle>Add a ready-made panel</DialogTitle>
        <DialogDescription>
          Pick one and it shows its information right away. There is no query to set up.
        </DialogDescription>
      </DialogHeader>
      <OptionCardGroup ariaLabel="Ready-made panels" mode="action" columns={2} onAction={onPick}>
        {[...widgets.values()].map((widget) => {
          const Icon = widget.icon ?? LayoutTemplate;
          return (
            <OptionCard
              key={widget.id}
              value={widget.id}
              icon={<Icon />}
              title={widget.title}
              description={widget.description}
              badge={
                placedWidgetIds.includes(widget.id) ? (
                  <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                    <Check aria-hidden className="size-3" />
                    On this dashboard
                  </span>
                ) : undefined
              }
            />
          );
        })}
      </OptionCardGroup>
    </DialogContent>
  </Dialog>
);
