import React, { useState } from "react";
import {
  Button,
  Input,
  FormRow,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  FormError,
  useSeedFormOnOpen,
  SaveChangesButton,
  DialogCancel,
} from "@checkstack/ui";
import {
  TeamOwnershipPicker,
  TeamAccessEditor,
} from "@checkstack/auth-frontend";
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import { catalogAccess, catalogResourceTypes } from "@checkstack/catalog-common";
import {
  catalogSaveError,
  deriveCatalogEditorErrors,
  hasCatalogEditorErrors,
} from "./catalog-editor.logic";

interface GroupEditorProps {
  open: boolean;
  onClose: () => void;
  onSave: (data: { name: string; teamId?: string }) => Promise<void>;
  initialData?: { id: string; name: string };
}

export const GroupEditor: React.FC<GroupEditorProps> = ({
  open,
  onClose,
  onSave,
  initialData,
}) => {
  const [name, setName] = useState(initialData?.name || "");
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>();

  // Global manage holders may create a team-less (global) group; team-scoped
  // creators must pick an owning team (the picker marks it required for them).
  const accessApi = useApi(accessApiRef);
  const { allowed: allowGlobal } = accessApi.useAccess(
    catalogAccess.group.manage,
  );

  // Seed the form ONCE per open transition. The parent rebuilds `initialData`
  // each render and realtime invalidations refetch while open, so a
  // `useEffect([open, initialData])` would re-seed on refetch and wipe edits.
  useSeedFormOnOpen(open, () => {
    setSubmitAttempted(false);
    setSaveError(undefined);
    setName(initialData?.name || "");
    setOwnerTeamId(null);
    setOwnerTeamError(null);
  });

  // One error model: inline messages under the fields after the first submit,
  // and the save failure inline above the buttons (never a toast-only error).
  const errors = deriveCatalogEditorErrors({ name });
  const nameError = submitAttempted ? errors.name : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setSaveError(undefined);
    if (hasCatalogEditorErrors(errors)) return;

    setLoading(true);
    setOwnerTeamError(null);
    try {
      await onSave({
        name: name.trim(),
        ...(initialData ? {} : { teamId: ownerTeamId ?? undefined }),
      });
      onClose();
    } catch (error) {
      const failure = catalogSaveError({ error, fallback: "Could not save the group." });
      if ("team" in failure) setOwnerTeamError(failure.team);
      else setSaveError(failure.form);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      {/* Top-anchored: inline errors, the team picker and (when editing) the
          team access list change the height while the dialog is open. */}
      <DialogContent size="md" anchor="top">
        <DialogHeader>
          <DialogTitle>{initialData ? "Edit group" : "New group"}</DialogTitle>
          <DialogDescription>
            {initialData
              ? "Rename the group and choose which teams can see or manage it."
              : "A group collects related systems, such as the parts of one user flow, so you can follow and filter them together."}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-4">
            <FormRow label="Name" htmlFor="group-name" required error={nameError}>
              <Input
                id="group-name"
                placeholder="e.g. Payment flow"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={nameError ? true : undefined}
                autoFocus
              />
            </FormRow>

            {/* Owning team picker - only when creating a new group. */}
            {!initialData && (
              <TeamOwnershipPicker
                value={ownerTeamId}
                onChange={(id) => {
                  setOwnerTeamId(id);
                  setOwnerTeamError(null);
                }}
                allowGlobal={allowGlobal}
                // Same name as the editor an existing group shows
                // ("Who can manage this"); more teams can be added after saving.
                error={ownerTeamError}
              />
            )}

            {/* Full team-access management - only when editing an existing
                group (needs its id). Groups have no detail page, so this is the
                home for adding/removing multiple teams and toggling privacy,
                mirroring how systems manage it on their detail page. It writes
                immediately, independent of this form's deferred Save. */}
            {initialData?.id && (
              <TeamAccessEditor
                resourceType={catalogResourceTypes.group}
                resourceId={initialData.id}
                compact
                expanded
                subject="this group"
              />
            )}

            <FormError>{saveError}</FormError>
          </div>
          <DialogFooter>
            <DialogCancel onClick={onClose} disabled={loading}>Cancel</DialogCancel>
            {initialData ? (
              // The teams below save at once; only the name waits for this button.
              <SaveChangesButton dirty={name !== initialData.name} pending={loading} />
            ) : (
              <Button type="submit" disabled={loading}>
                {loading ? "Saving..." : "Create group"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
