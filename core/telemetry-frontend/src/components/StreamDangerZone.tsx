import { ActionIcon, DangerZone } from "@checkstack/ui";

export interface StreamDangerZoneProps {
  streamName: string;
  /** What the stream keeps, as a plural: "log lines and patterns". */
  keeps: string;
  pending: boolean;
  onDelete: () => void;
}

/**
 * The "Danger zone" of the log, metric and trace stream settings tabs: one
 * typed-name-confirmed delete on the kit {@link DangerZone}. Each stream plugin
 * says what it keeps and supplies the gated delete mutation; the
 * plugin hides the whole section when the caller may not delete.
 */
export function StreamDangerZone({
  streamName,
  keeps,
  pending,
  onDelete,
}: StreamDangerZoneProps) {
  return (
    <DangerZone
      description={`Deletes the stream with its ${keeps}. Sources that send only to this stream are deleted too. This cannot be undone.`}
      actionLabel="Delete stream"
      actionIcon={<ActionIcon kind="delete" />}
      pending={pending}
      onConfirm={onDelete}
      confirm={{
        type: "stream",
        name: streamName,
        loses: `Its ${keeps} and the sources that send only to it are deleted too.`,
        typeToConfirm: true,
      }}
    />
  );
}
