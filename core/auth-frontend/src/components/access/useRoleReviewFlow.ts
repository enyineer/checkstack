import { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { useToast, toastError } from "@checkstack/ui";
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
  const toast = useToast();
  const [request, setRequest] = useState<RoleReviewRequest>();
  const [model, setModel] = useState<RoleDiffModel>();
  const [open, setOpen] = useState(false);

  // `useGatedMutation` fuses the access verdict: `allowed` is false without
  // `auth.roles.manage`, and `review` refuses to open the dialog then.
  const create = authClient.createCustomRole.useGatedMutation({
    onError: (error) => toastError(toast, "Failed to create role", error),
  });
  const update = authClient.updateCustomRole.useGatedMutation({
    onError: (error) => toastError(toast, "Failed to update role", error),
  });
  const saving = create.isPending || update.isPending;
  const allowed = create.allowed && update.allowed;

  const review = async (next: RoleReviewRequest): Promise<void> => {
    if (!catalog || !allowed) return;
    setRequest(next);
    setModel(undefined);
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
    } catch (error) {
      setOpen(false);
      toastError(toast, "Could not check the change", error);
    }
  };

  const confirm = async (): Promise<void> => {
    if (!request || !model?.canSave) return;
    try {
      if (request.roleId === undefined) {
        await create.mutateAsync({
          name: request.name,
          description: request.description,
          ...request.draft,
        });
        toast.success("Role created");
      } else {
        await update.mutateAsync({
          id: request.roleId,
          name: request.name,
          description: request.description,
          ...request.draft,
        });
        toast.success("Role updated");
      }
      setOpen(false);
      request.onSaved?.();
    } catch {
      // The mutation's onError already showed the reason; keep the review open
      // so the admin can go back and adjust.
    }
  };

  return {
    review,
    allowed,
    saving,
    dialogProps: {
      open,
      onOpenChange: setOpen,
      title: request?.title ?? "Review changes",
      model,
      saving,
      confirmLabel: request?.confirmLabel,
      onConfirm: () => void confirm(),
    },
  };
}
