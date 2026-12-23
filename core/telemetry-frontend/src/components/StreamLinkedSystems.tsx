import { useMemo } from "react";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { QueryErrorState } from "@checkstack/ui";
import {
  StreamSystemLinksSlot,
  type StreamSystemLinksSlotContext,
} from "@checkstack/telemetry-common";

/** The slice of a gated links query the section reads. */
export interface StreamLinksQuery {
  state: string;
  error?: unknown;
  refetch: () => unknown;
}

export interface StreamLinkedSystemsProps {
  /** The stream's id (the draft re-seeds when it changes). */
  streamId: string;
  /** `qualifyResourceType({ pluginId, resource: "stream" })` of the owning plugin. */
  accessResourceType: string;
  /** The gated `listSystemLinks` query (loaded with `gcTime: 0`). */
  links: StreamLinksQuery;
  /** The saved system ids once the links query is ready. */
  savedSystemIds: string[] | undefined;
  onSave: (systemIds: string[]) => void;
  saving: boolean;
  canManage: boolean;
  /** The caller holds the global stream manage rule (may link any readable system). */
  allowAnyReadable: boolean;
  /** Observed `service.name` values offered as link suggestions. */
  serviceNames: string[];
  serviceNamesLoading: boolean;
  /** Section description naming what this stream kind reports. */
  description: string;
}

/**
 * The "Linked systems" settings section shared by the log, metric and trace
 * streams. The catalog fills `StreamSystemLinksSlot` with the card (draft,
 * dirty and save-button chrome); this component owns the common read-state
 * handling and slot context, while each stream plugin wires its own RPCs.
 *
 * A failed links read must not seed an empty draft (saving it would unlink
 * every system), and a denied one hides the section.
 */
export function StreamLinkedSystems({
  streamId,
  accessResourceType,
  links,
  savedSystemIds,
  onSave,
  saving,
  canManage,
  allowAnyReadable,
  serviceNames,
  serviceNamesLoading,
  description,
}: StreamLinkedSystemsProps) {
  const context = useMemo<StreamSystemLinksSlotContext>(
    () => ({
      accessResourceType,
      streamKey: streamId,
      savedSystemIds,
      onSave,
      saving,
      canManage,
      allowAnyReadable,
      suggestions: { serviceNames, loading: serviceNamesLoading },
      description,
    }),
    [
      accessResourceType,
      streamId,
      savedSystemIds,
      onSave,
      saving,
      canManage,
      allowAnyReadable,
      serviceNames,
      serviceNamesLoading,
      description,
    ],
  );

  if (links.state === "denied") return null;
  if (links.state === "error") {
    return (
      <QueryErrorState
        error={links.error}
        resource="linked systems"
        onRetry={() => void links.refetch()}
      />
    );
  }

  return <ExtensionSlot slot={StreamSystemLinksSlot} context={context} />;
}
