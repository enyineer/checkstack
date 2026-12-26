import { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { extractErrorMessage, doneText, CHANGES_SAVED } from "@checkstack/common";
import {
  AuthApi,
  type CapabilityCatalog,
  type PreviewRoleChangeInput,
} from "@checkstack/auth-common";
import {
  buildRoleDiffModel,
  type RoleDiffModel,
} from "./role-preview.logic";

/** What a role save sends (the same draft the preview checked). */
export interface RoleReviewRequest {
  /** Existing role to change; omit to create a custom role. */
  roleId?: string;
  name: string;
  description?: string;
  draft: {
    basePreset: NonNullable<PreviewRoleChangeInput["basePreset"]>;
    addedCapabilities: string[];
    removedCapabilities: string[];
    extraRules: string[];
  };
  /** Dialog title, e.g. `Save "On-call"?`. */
  title: string;
  confirmLabel?: string;
  /** Runs after a successful save (close the editor, refetch, ...). */
  onSaved?: () => void;
}

/**
 * The "preview, review, then save" flow shared by the role editor and the guest
 * access editor. `review` asks the server for a dry run (`previewRoleChange`)
 * and opens the diff dialog; confirming writes the SAME draft with
 * `createCustomRole` / `updateCustomRole`. Nothing is written without the
 * review, and an invalid draft can never be confirmed.
 */
export function useRoleReviewFlow({
  catalog,
}: {
  catalog: CapabilityCatalog | undefined;
}) {
  const authClient = usePluginClient(AuthApi);
  const [request, setRequest] = useState<RoleReviewRequest>();
  const [model, setModel] = useState<RoleDiffModel>();
  const [open, setOpen] = useState(false);
  // A failed check or save is shown in the review dialog (never toast-only),
  // which stays open so the admin can go back and adjust.
  const [error, setError] = useState<string>();

  // `useGatedMutation` fuses the access verdict: `allowed` is false without
  // `auth.roles.manage`, and `review` refuses to open the dialog then.
  const create = authClient.createCustomRole.useGatedMutation({
    toast: { ok: doneText({ thing: "Role", done: "created" }) },
  });
  const update = authClient.updateCustomRole.useGatedMutation({
    toast: { ok: CHANGES_SAVED },
  });
  const saving = create.isPending || update.isPending;
  const allowed = create.allowed && update.allowed;
  const accessLoading = create.accessLoading || update.accessLoading;

  const review = async (next: RoleReviewRequest): Promise<void> => {
    if (!catalog || !allowed) return;
    setRequest(next);
    setModel(undefined);
    setError(undefined);
    setOpen(true);
    try {
      const preview = await authClient.previewRoleChange.call({
        roleId: next.roleId,
        name: next.name,
        basePreset: next.draft.basePreset,
        addedCapabilities: next.draft.addedCapabilities,
        removedCapabilities: next.draft.removedCapabilities,
        extraRules: next.draft.extraRules,
      });
      setModel(
        buildRoleDiffModel({
          preview,
          catalog,
          draft: next.draft,
          isNew: next.roleId === undefined,
        }),
      );
    } catch (previewError) {
      setError(
        `Could not check the change: ${extractErrorMessage(previewError, "unknown error")}`,
      );
    }
  };

  const confirm = async (): Promise<void> => {
    if (!request || !model?.canSave) return;
    setError(undefined);
    try {
      const payload = {
        name: request.name,
        description: request.description,
        ...request.draft,
      };
      await (request.roleId === undefined
        ? create.mutateAsync(payload)
        : update.mutateAsync({ id: request.roleId, ...payload }));
      setOpen(false);
      request.onSaved?.();
    } catch (saveError) {
      // Keep the review open so the admin can go back and adjust.
      setError(extractErrorMessage(saveError, "Could not save the role."));
    }
  };

  return {
    review,
    allowed,
    /** The access verdict is still being resolved. */
    accessLoading,
    saving,
    dialogProps: {
      open,
      onOpenChange: setOpen,
      title: request?.title ?? "Review changes",
      model,
      saving,
      error,
      confirmLabel: request?.confirmLabel,
      onConfirm: () => void confirm(),
    },
  };
}
