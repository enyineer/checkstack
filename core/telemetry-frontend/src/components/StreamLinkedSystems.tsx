import { useCallback, useMemo } from "react";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { QueryErrorState, useEditorForm } from "@checkstack/ui";
import {
  StreamSystemLinksSlot,
  type StreamSystemLinksSlotContext,
} from "@checkstack/telemetry-common";
import { useStreamSettingsPart } from "./StreamSettingsPage";
import { sameSystems } from "./linkedSystems.logic";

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
  /** Save the new full set (the gated `setSystemLinks`); throws when it fails. */
  onSave: (systemIds: string[]) => Promise<unknown>;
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
 * streams. The catalog fills `StreamSystemLinksSlot` with the picker; this
 * component owns the draft, which the page's one save bar saves, while each
 * stream plugin wires its own RPCs.
 *
 * Nothing is saved before the links were read (an empty draft would unlink
 * every system), and a denied read hides the section.
 */
export function StreamLinkedSystems({
  streamId,
  accessResourceType,
  links,
  savedSystemIds,
  onSave,
  canManage,
  allowAnyReadable,
  serviceNames,
  serviceNamesLoading,
  description,
}: StreamLinkedSystemsProps) {
  // Load the links with `gcTime: 0`, so a stale entry cannot seed the draft.
  const editor = useEditorForm<string[], string[]>({
    data: savedSystemIds,
    key: () => streamId,
    toForm: (ids) => ids,
    initial: [],
    isEqual: (a, b) => sameSystems({ a, b }),
  });
  const { form: systemIds, setForm } = editor;
  const onSystemIdsChange = useCallback((next: string[]) => setForm(next), [setForm]);
  const { pending } = useStreamSettingsPart({
    id: "systems",
    dirty: editor.isSeeded && editor.dirty,
    // Nothing to save while the links are not shown (denied or failed).
    canSave: canManage && links.state === "ready",
    save: () => editor.submit(onSave),
    reset: editor.reset,
  });
  const disabled = !canManage || pending || !editor.isSeeded;

  const context = useMemo<StreamSystemLinksSlotContext>(
    () => ({
      accessResourceType,
      streamId,
      savedSystemIds,
      systemIds,
      onSystemIdsChange,
      disabled,
      canManage,
      allowAnyReadable,
      suggestions: { serviceNames, loading: serviceNamesLoading },
      description,
    }),
    [
      accessResourceType,
      streamId,
      savedSystemIds,
      systemIds,
      onSystemIdsChange,
      disabled,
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
