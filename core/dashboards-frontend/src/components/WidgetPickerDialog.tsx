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
      {/* Toggle mode with nothing ever pressed: each card is a one-shot "add this". */}
      <OptionCardGroup
        ariaLabel="Widgets"
        mode="toggle"
        columns={2}
        values={[]}
        onValuesChange={(picked) => {
          const [widgetId] = picked;
          if (widgetId !== undefined) onPick(widgetId);
        }}
      >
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
                    on dashboard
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
