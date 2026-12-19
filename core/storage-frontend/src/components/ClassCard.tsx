import React from "react";
import { AlertTriangle, CheckCircle2, MoveRight } from "lucide-react";
import type {
  AdapterInfo,
  ClassSelection,
  MoveState,
  StorageSizeClass,
} from "@checkstack/storage-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Badge,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  formatBytes,
  usePerformance,
  Label,
} from "@checkstack/ui";
import {
  adaptersForClass,
  moveProgressPercent,
  sizeClassHint,
  sizeClassLabel,
} from "../storage.logic";

const NONE = "__none__";

export interface ClassCardProps {
  selection: ClassSelection;
  adapters: readonly AdapterInfo[];
  move: MoveState;
  pending: { objects: number; bytes: number };
  /** Files are stored in this class (turning large storage off needs none). */
  storedObjects: number;
  canChange: boolean;
  busy: boolean;
  onSelect(args: {
    sizeClass: StorageSizeClass;
    adapterId: string | null;
  }): void;
  onMove(args: { sizeClass: StorageSizeClass }): void;
  onSetup(args: { adapterId: string }): void;
}

/** One size class: its adapter, its state, the picker and the move controls. */
export const ClassCard: React.FC<ClassCardProps> = ({
  selection,
  adapters,
  move,
  pending,
  storedObjects,
  canChange,
  busy,
  onSelect,
  onMove,
  onSetup,
}) => {
  const { isLowPower } = usePerformance();
  const { sizeClass } = selection;
  const tier = sizeClass;
  const { selectable, excluded } = adaptersForClass({ adapters, sizeClass });
  const chosen = adapters.find((adapter) => adapter.id === selection.adapterId);
  const canTurnOff =
    sizeClass === "large" &&
    selection.adapterId !== null &&
    storedObjects === 0;
  const running = move.status === "running";
  const percent = moveProgressPercent({ move });
  const target =
    chosen?.displayName ?? "the chosen adapter";

  return (
    <div
      className="rounded-md border border-border bg-card p-4 space-y-3"
      data-testid={`class-${sizeClass}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-bold">
            {sizeClassLabel({ sizeClass })}
          </h3>
          <p className="text-sm text-muted-foreground">
            {sizeClassHint({ sizeClass })}
          </p>
        </div>
        {selection.state === "ready" ? (
          <Badge variant="outline">
            <CheckCircle2 className="mr-1 size-3" aria-hidden />
            Ready
          </Badge>
        ) : (
          <Badge variant="destructive">
            {selection.state === "missing-adapter"
              ? "Adapter missing"
              : "Not configured"}
          </Badge>
        )}
      </div>

      {selection.state !== "ready" && (
        <Alert variant="warning">
          <AlertIcon>
            <AlertTriangle />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>
              {selection.adapterId === null && sizeClass === "large"
                ? "No large-file storage is configured"
                : "This class cannot store files yet"}
            </AlertTitle>
            <AlertDescription>
              {selection.message ?? "Choose an adapter below."} Features that
              keep large files stay unavailable until this is set up.
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}

      <div className="space-y-1.5">
        <Label className="leading-normal text-sm font-medium" htmlFor={`select-${sizeClass}`}>
          Store new files of the {tier} class on
        </Label>
        <Select
          value={selection.adapterId ?? NONE}
          disabled={!canChange || busy || running}
          onValueChange={(value) =>
            onSelect({ sizeClass, adapterId: value === NONE ? null : value })
          }
        >
          <SelectTrigger
            id={`select-${sizeClass}`}
            aria-label={`Adapter for the ${tier} class`}
          >
            <SelectValue placeholder="Choose an adapter" />
          </SelectTrigger>
          <SelectContent>
            {sizeClass === "large" && (
              <SelectItem
                value={NONE}
                disabled={!canTurnOff && selection.adapterId !== null}
              >
                None (large files unavailable)
              </SelectItem>
            )}
            {selectable.map((adapter) => (
              <SelectItem key={adapter.id} value={adapter.id}>
                {adapter.displayName}
                {adapter.configured ? "" : " (needs setup)"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {excluded.map(({ adapter, reason }) => (
          <p key={adapter.id} className="text-xs text-muted-foreground">
            {reason}
          </p>
        ))}
        {sizeClass === "large" &&
          selection.adapterId !== null &&
          !canTurnOff && (
            <p className="text-xs text-muted-foreground">
              Large files are stored. Move them to another adapter before
              turning large-file storage off.
            </p>
          )}
        {chosen && !chosen.configured && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onSetup({ adapterId: chosen.id })}
          >
            Set up {chosen.displayName}
          </Button>
        )}
      </div>

      {pending.objects > 0 && !running && selection.state === "ready" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-inset p-3">
          <p className="text-sm">
            {pending.objects} {pending.objects === 1 ? "file" : "files"} (
            {formatBytes(pending.bytes)}) are on another adapter. New files go
            to {target}; existing ones stay readable where they are.
          </p>
          <Button
            size="sm"
            disabled={!canChange || busy}
            onClick={() => onMove({ sizeClass })}
          >
            <MoveRight className="size-4" aria-hidden />
            Move {pending.objects} {pending.objects === 1 ? "file" : "files"} to{" "}
            {target}
          </Button>
        </div>
      )}

      {running && (
        <div className="space-y-1.5" aria-live="polite">
          <div className="flex justify-between text-sm">
            <span>
              Moving files to {move.target ?? target}
              {isLowPower ? "" : "..."}
            </span>
            <span>
              {move.moved} of {move.total} ({percent}%)
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-2 w-full overflow-hidden rounded bg-surface-inset"
          >
            <div
              className="h-full bg-primary"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {formatBytes(move.bytesMoved)} moved so far.
          </p>
        </div>
      )}

      {move.status === "error" && (
        <Alert variant="error">
          <AlertContent>
            <AlertTitle>The move stopped</AlertTitle>
            <AlertDescription>
              {move.error ?? "The move failed."} Files already moved stay on the
              new adapter. Start the move again to continue.
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}
      {move.status === "completed" && pending.objects === 0 && (
        <p className="text-sm text-muted-foreground">
          Last move finished: {move.moved} {move.moved === 1 ? "file" : "files"}{" "}
          ({formatBytes(move.bytesMoved)}).
        </p>
      )}
    </div>
  );
};
