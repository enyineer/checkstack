import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { extractErrorMessage } from "@checkstack/common";
import {
  sloObjectiveEditForm,
  sloObjectiveForm,
  sloObjectiveFormSchema,
  type SloObjectiveFormValue,
} from "@checkstack/slo-common";
import { SloApi, type SloObjective } from "../api";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormError,
  SchemaForm,
  useConfirm,
  useUnsavedChanges,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import { sloEditorInitialValue, sloEditorIsDirty } from "./sloEditor.logic";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  objective?: SloObjective;
  /** Pre-selects the system of a new objective (e.g. the page's system filter). */
  initialSystemId?: string;
  onSave: () => void;
}

/**
 * Create or edit an SLO objective. The fields, sections, bounds and the
 * one-line summary all come from `sloObjectiveForm` in `@checkstack/slo-common`
 * - the same definition the API, the AI propose tool and the `SLO` GitOps kind
 * use. Systems and health checks are searchable pickers that only offer what
 * the signed-in user may use (`field.resource`).
 */
export const SloEditor: React.FC<Props> = ({
  open,
  onOpenChange,
  objective,
  initialSystemId,
  onSave,
}) => {
  const sloClient = usePluginClient(SloApi);
  const confirm = useConfirm();

  const initialValue = React.useMemo(
    () => sloEditorInitialValue({ objective, initialSystemId }),
    [objective, initialSystemId],
  );
  const [value, setValue] = useState<Record<string, unknown>>(initialValue);
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Remount the form per opening so its "first submit" state starts fresh.
  const [formKey, setFormKey] = useState(0);

  useSeedFormOnOpen(open, () => {
    setValue(initialValue);
    setOwnerTeamId(null);
    setOwnerTeamError(null);
    setSubmitError(null);
    setFormKey((key) => key + 1);
  });

  const isDirty =
    sloEditorIsDirty({ value, initialValue }) || ownerTeamId !== null;
  useUnsavedChanges({ isDirty: open && isDirty });

  const createMutation = sloClient.createObjective.useMutation({
    toast: { ok: "SLO objective created" },
    onSuccess: () => onSave(),
  });
  const updateMutation = sloClient.updateObjective.useMutation({
    toast: { ok: "SLO objective updated" },
    onSuccess: () => onSave(),
  });

  const handleSubmit = async (parsed: Partial<SloObjectiveFormValue>) => {
    setSubmitError(null);
    setOwnerTeamError(null);
    try {
      await (objective
        ? updateMutation.mutateAsync({ id: objective.id, ...parsed })
        : createMutation.mutateAsync({
            ...sloObjectiveFormSchema.parse(parsed),
            teamId: ownerTeamId ?? undefined,
          }));
    } catch (error) {
      const teamError = teamCreateErrorMessage(error);
      if (teamError) setOwnerTeamError(teamError);
      else setSubmitError(extractErrorMessage(error));
      // Keep the form open with the reason shown.
      throw error;
    }
  };

  const requestClose = async () => {
    const saving = createMutation.isPending || updateMutation.isPending;
    if (isDirty && !saving) {
      const confirmed = await confirm({
        title: "Discard changes?",
        description:
          "You have unsaved changes. Are you sure you want to discard them?",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        variant: "warning",
      });
      if (!confirmed) return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          void requestClose();
          return;
        }
        onOpenChange(true);
      }}
    >
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>
            {objective ? "Edit SLO objective" : "Create SLO objective"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {objective
              ? "Change the target, window and error budget of this objective"
              : "Define a new service level objective for a system"}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!objective && (
            // An SLO follows its system: the teams that manage the system
            // manage the SLO, so an owning team is optional.
            <TeamOwnershipPicker
              value={ownerTeamId}
              onChange={(id) => {
                setOwnerTeamId(id);
                setOwnerTeamError(null);
              }}
              allowGlobal
              label="Owning team (optional)"
              error={ownerTeamError}
            />
          )}
          <FormError>{submitError}</FormError>
          {objective ? (
            <SchemaForm
              key={formKey}
              idPrefix="slo-edit"
              form={sloObjectiveEditForm}
              value={value}
              onChange={setValue}
              initialValue={initialValue}
              onDiscard={() => setValue(initialValue)}
              onSubmit={handleSubmit}
              saveBar="static"
              submitLabel="Save changes"
            />
          ) : (
            <SchemaForm
              key={formKey}
              idPrefix="slo-create"
              form={sloObjectiveForm}
              value={value}
              onChange={setValue}
              initialValue={initialValue}
              onDiscard={() => setValue(initialValue)}
              onSubmit={handleSubmit}
              saveBar="static"
              submitLabel="Create SLO"
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
