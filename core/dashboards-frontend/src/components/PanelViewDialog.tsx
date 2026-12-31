import React from "react";
import type { ResolvedTimeRange, TimeRange } from "@checkstack/common";
import type { Panel } from "@checkstack/dashboards-common";
import { Dialog, DialogContent, DialogTitle, cn } from "@checkstack/ui";
import type {
  RegisteredDataSource,
  RegisteredVisualization,
} from "../hooks/registries";
import { DashboardPanel } from "./DashboardPanel";

/** The room a dialog gives its content: 85% of the screen minus its padding. */
function dialogContentMaxPx(): number {
  return Math.round(globalThis.innerHeight * 0.85) - 32;
}

/**
 * One panel in a large dialog. The dialog is the panel's card. A chart fills
 * it; a list, a table or a text is as tall as its content, so two lines do not
 * open an empty screen.
 */
export const PanelViewDialog: React.FC<{
  panel: Panel | null;
  onClose: () => void;
  systemId: string | null;
  timeRange: ResolvedTimeRange;
  onTimeRangeChange?: (range: TimeRange) => void;
  dataSources: ReadonlyMap<string, RegisteredDataSource>;
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
}> = ({
  panel,
  onClose,
  systemId,
  timeRange,
  onTimeRangeChange,
  dataSources,
  visualizations,
}) => {
  const fits =
    panel !== null &&
    visualizations.get(panel.type)?.metadata.contentHeight === "auto";
  return (
    <Dialog open={panel !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="full"
        // The panel says what it is; nothing more to describe.
        aria-describedby={undefined}
        className={cn(
          "flex w-[94vw] flex-col overflow-hidden p-3",
          fits ? "max-w-5xl" : "h-[85dvh] max-h-[85dvh] max-w-[94vw]",
        )}
      >
        <DialogTitle className="sr-only">{panel?.title ?? "Panel"}</DialogTitle>
        {panel && (
          // A chart measures its own box: give it the dialog's full height.
          <div className={fits ? undefined : "min-h-0 flex-1"}>
            <DashboardPanel
              panel={panel}
              systemId={systemId}
              timeRange={timeRange}
              onTimeRangeChange={onTimeRangeChange}
              dataSources={dataSources}
              visualizations={visualizations}
              eager
              inDialog
              fitContent={fits}
              fitMaxPx={dialogContentMaxPx()}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
