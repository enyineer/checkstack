import { ChevronUp } from "lucide-react";
import { Button } from "@checkstack/ui";

/**
 * The tour folded to one row (the shell's bottom dock on a narrow screen): the
 * current step and a way back, so the page is almost entirely visible.
 */
export function TourCollapsedRow({
  title,
  position,
  onExpand,
}: {
  title: string;
  /** Zero-based step index and the step count, when a step is current. */
  position: { index: number; total: number } | undefined;
  onExpand: () => void;
}): React.ReactElement {
  return (
    <Button
      variant="ghost"
      onClick={onExpand}
      data-testid="tour-collapsed-row"
      className="h-auto min-h-11 w-full justify-start gap-2 rounded-none px-3 py-2 text-left text-sm font-normal"
    >
      {position && (
        <span className="shrink-0 font-mono text-xs text-muted-foreground">
          {position.index + 1}/{position.total}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate font-semibold text-foreground">
        {title}
      </span>
      <span className="flex shrink-0 items-center gap-1 text-xs text-link">
        Show steps
        <ChevronUp className="size-3.5" aria-hidden />
      </span>
    </Button>
  );
}
