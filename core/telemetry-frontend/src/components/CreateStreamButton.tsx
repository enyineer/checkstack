import React, { useState } from "react";
import { Plus } from "lucide-react";
import {
  accessApiRef,
  ExtensionComponent,
  useApi,
  useSlotExtensions,
  type SlotExtensionEntry,
} from "@checkstack/frontend-api";
import {
  CreateStreamSlot,
  STREAM_KIND_WORDS,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import { Button, type ButtonProps } from "@checkstack/ui";

export interface CreateStreamButtonProps {
  signal: TelemetrySignal;
  /** The new stream, once it exists. */
  onCreated: (stream: { id: string; name: string }) => void;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
}

/**
 * "New log stream", for a page that needs a stream and does not own one.
 * It opens the dialog of the stream plugin. Nothing shows when the plugin is
 * not installed or the person may not create one.
 */
export function CreateStreamButton({
  signal,
  ...props
}: CreateStreamButtonProps): React.ReactElement | null {
  const entry = useSlotExtensions(CreateStreamSlot).find(
    (candidate) => candidate.metadata.signal === signal,
  );
  return entry ? <GatedCreateButton entry={entry} {...props} /> : null;
}

function GatedCreateButton({
  entry,
  onCreated,
  variant,
  size,
}: Omit<CreateStreamButtonProps, "signal"> & {
  entry: SlotExtensionEntry<typeof CreateStreamSlot>;
}): React.ReactElement | null {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useGateAccess(entry.metadata.gate);
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        New {STREAM_KIND_WORDS[entry.metadata.signal].singular}
      </Button>
      {open && (
        <ExtensionComponent
          extension={entry}
          context={{ open, onOpenChange: setOpen, onCreated }}
        />
      )}
    </>
  );
}
