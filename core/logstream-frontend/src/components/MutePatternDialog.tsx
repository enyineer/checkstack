import { useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@checkstack/ui";
import {
  MAX_PATTERN_MUTE_REASON_CHARS,
  type LogPattern,
} from "@checkstack/logstream-common";
import { PatternTemplate } from "./PatternTemplate";
import {
  MUTE_DURATIONS,
  resolveMuteUntil,
  type MuteDurationId,
} from "../lib/pattern-mute";

export interface MutePatternDialogProps {
  /** The pattern to mute; the dialog is open while this is non-null. */
  pattern: LogPattern | null;
  onClose: () => void;
  onConfirm: (input: { reason?: string; until?: Date }) => void;
  isPending: boolean;
}

/**
 * Confirm a pattern mute with an optional reason and duration. Explains what
 * muting does (and does not do) so it is not confused with hiding.
 */
export function MutePatternDialog({
  pattern,
  onClose,
  onConfirm,
  isPending,
}: MutePatternDialogProps) {
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState<MuteDurationId>("indefinite");

  const close = () => {
    setReason("");
    setDuration("indefinite");
    onClose();
  };

  return (
    <Dialog open={pattern !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mute pattern</DialogTitle>
          <DialogDescription>
            Lines matching this pattern are still stored, searchable and
            counted, but stop counting toward the stream&apos;s error metrics,
            error-rate health checks, anomaly detection and error-spike events.
            Health checks that watch this exact pattern keep alerting.
          </DialogDescription>
        </DialogHeader>

        {pattern && (
          <div className="rounded-md border bg-surface-inset p-2">
            <PatternTemplate template={pattern.template} />
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="mute-duration">Mute for</Label>
          <Select
            value={duration}
            onValueChange={(v) => setDuration(v as MuteDurationId)}
          >
            <SelectTrigger id="mute-duration">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MUTE_DURATIONS.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="mute-reason">Reason (optional)</Label>
          <Textarea
            id="mute-reason"
            value={reason}
            maxLength={MAX_PATTERN_MUTE_REASON_CHARS}
            placeholder="e.g. known retry noise, fix tracked in OPS-123"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={close} disabled={isPending}>
            Cancel
          </Button>
          <Button
            disabled={isPending}
            onClick={() => {
              const trimmed = reason.trim();
              onConfirm({
                reason: trimmed.length > 0 ? trimmed : undefined,
                until: resolveMuteUntil({ duration, now: new Date() }),
              });
              setReason("");
              setDuration("indefinite");
            }}
          >
            {isPending ? "Muting..." : "Mute pattern"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
