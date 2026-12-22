import { DangerZone } from "@checkstack/ui";
import { Trash } from "lucide-react";

export interface StreamDangerZoneProps {
  /** The stream's name: shown in, and typed to confirm, the delete. */
  streamName: string;
  /**
   * What the delete cascades through, for the confirmation sentence "...and
   * every {owned} it owns" (e.g. "log line, pattern, aggregate and source token").
   */
  owned: string;
  /** The section description: what is removed and who is affected. */
  description: string;
  /** The delete is in flight. */
  pending: boolean;
  /** Runs after the user typed the stream name to confirm. */
  onDelete: () => void;
}

/**
 * The "Danger zone" of the log, metric and trace stream settings tabs: one
 * typed-name-confirmed delete on the kit {@link DangerZone}. Each stream plugin
 * supplies its own cascade/description copy and the gated delete mutation; the
 * plugin hides the whole section when the caller may not delete.
 */
export function StreamDangerZone({
  streamName,
  owned,
  description,
  pending,
  onDelete,
}: StreamDangerZoneProps) {
  return (
    <DangerZone
      description={description}
      actionLabel="Delete stream"
      actionIcon={<Trash className="size-4" />}
      pending={pending}
      onConfirm={onDelete}
      confirm={{
        title: `Delete ${streamName}`,
        description: (
          <>
            This permanently deletes <strong>{streamName}</strong> and every{" "}
            {owned} it owns. This action cannot be undone.
          </>
        ),
        confirmPhrase: streamName,
        confirmPhraseLabel: (
          <>
            Type <strong>{streamName}</strong> to confirm:
          </>
        ),
        confirmLabel: "Delete stream",
      }}
    />
  );
}
