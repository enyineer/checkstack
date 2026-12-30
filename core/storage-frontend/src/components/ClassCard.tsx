import { countLabel } from "@checkstack/common";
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
  Panel,
  ProgressBar,
  Subheading,
  IdText,
} from "@checkstack/ui";
import {
  adaptersForClass,
  moveProgressPercent,
  placeNotice,
  sizeClassHint,
  sizeClassLabel,
  storageOptionName,
} from "../storage.logic";

const NONE = "__none__";

export interface ClassCardProps {
  selection: ClassSelection;
  adapters: readonly AdapterInfo[];
  move: MoveState;
  pending: { objects: number; bytes: number };
  /** How many files of this size are stored (turning large files off needs none). */
  storedObjects: number;
  canChange: boolean;
  busy: boolean;
  /** The chosen option is being tested right now. */
  testing: boolean;
  onSelect(args: {
    sizeClass: StorageSizeClass;
    adapterId: string | null;
  }): void;
  onMove(args: { sizeClass: StorageSizeClass }): void;
  onSetup(args: { adapterId: string }): void;
}

/** One size of files: where new ones go, whether that works, and the move of older ones. */
export const ClassCard: React.FC<ClassCardProps> = ({
  selection,
  adapters,
  move,
  pending,
  storedObjects,
  canChange,
  busy,
  testing,
  onSelect,
  onMove,
  onSetup,
}) => {
  const { isLowPower } = usePerformance();
  const { sizeClass } = selection;
  const { selectable, excluded } = adaptersForClass({ adapters, sizeClass });
  const chosen = adapters.find((adapter) => adapter.id === selection.adapterId);
  const canTurnOff =
    sizeClass === "large" &&
    selection.adapterId !== null &&
    storedObjects === 0;
  const running = move.status === "running";
  const percent = moveProgressPercent({ move });
  const target = chosen?.displayName ?? "the chosen option";
  const notice = placeNotice({ selection, adapters });

  return (
    <Panel
      padding="lg"
      className="space-y-3"
      data-testid={`class-${sizeClass}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Subheading>{sizeClassLabel({ sizeClass })}</Subheading>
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
          <Badge
            variant={selection.state === "missing-adapter" ? "destructive" : "outline"}
          >
            {selection.state === "missing-adapter" ? "Not working" : "Not set up"}
          </Badge>
        )}
      </div>

      {notice && (
        <Alert tone="warning">
          <AlertIcon>
            <AlertTriangle />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>{notice.title}</AlertTitle>
            <AlertDescription>{notice.nextStep}</AlertDescription>
          </AlertContent>
        </Alert>
      )}

      <div className="space-y-1.5">
        <Label className="leading-normal text-sm font-medium" htmlFor={`select-${sizeClass}`}>
          Where new {sizeClassLabel({ sizeClass }).toLowerCase()} go
        </Label>
        <Select
          value={selection.adapterId ?? NONE}
          disabled={!canChange || busy || running}
          onValueChange={(value) =>
            onSelect({ sizeClass, adapterId: value === NONE ? null : value })
          }
        >
          <SelectTrigger id={`select-${sizeClass}`}>
            <SelectValue placeholder="Choose where" />
          </SelectTrigger>
          <SelectContent>
            {sizeClass === "large" && (
              <SelectItem
                value={NONE}
                disabled={!canTurnOff && selection.adapterId !== null}
              >
                Nowhere (large files are off)
              </SelectItem>
            )}
            {selectable.map((adapter) => (
              <SelectItem key={adapter.id} value={adapter.id}>
                {adapter.displayName}
                {adapter.configured ? "" : " (not set up)"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {testing && (
          <p className="text-xs text-muted-foreground" role="status">
            Testing it first...
          </p>
        )}
        {excluded.map(({ adapter, reason }) => (
          <p key={adapter.id} className="text-xs text-muted-foreground">
            {reason}
          </p>
        ))}
        {sizeClass === "large" &&
          selection.adapterId !== null &&
          !canTurnOff && (
            <p className="text-xs text-muted-foreground">
              You can turn large files off once none are stored. Remove them
              where they are used first.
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
        <Panel
          surface="inset"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <p className="text-sm">
            {pending.objects} {pending.objects === 1 ? "file" : "files"} (
            {formatBytes(pending.bytes)}) {pending.objects === 1 ? "is" : "are"}{" "}
            stored somewhere else. {pending.objects === 1 ? "It stays" : "They stay"}{" "}
            readable there.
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
        </Panel>
      )}

      {running && (
        <div className="space-y-1.5" aria-live="polite">
          <div className="flex justify-between text-sm">
            <span>
              Moving files to{" "}
              {move.target
                ? storageOptionName({ adapters, id: move.target })
                : target}
              {isLowPower ? "" : "..."}
            </span>
            <span>
              {move.moved} of {move.total} ({percent}%)
            </span>
          </div>
          <ProgressBar value={percent} ariaLabel="Moving files" />
          <p className="text-xs text-muted-foreground">
            {formatBytes(move.bytesMoved)} moved so far.
          </p>
        </div>
      )}

      {move.status === "error" && (
        <Alert tone="danger">
          <AlertContent>
            <AlertTitle>The move stopped</AlertTitle>
            <AlertDescription>
              {move.error ?? "The move failed."} No file is lost: moved files
              are in the new place, the others are still where they were. Start
              the move again to continue.
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}
      {move.status === "completed" && move.missing > 0 && (
        <Alert tone="warning">
          <AlertContent>
            <AlertTitle>
              {countLabel({ count: move.missing, singular: "file" })} could not
              be moved
            </AlertTitle>
            <AlertDescription>
              The old storage no longer has them. Every other file was moved.
              <ul className="mt-1 [overflow-wrap:anywhere]">
                {move.missingObjects.map((name) => (
                  <li key={name}>
                    <IdText>{name}</IdText>
                  </li>
                ))}
              </ul>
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
    </Panel>
  );
};
