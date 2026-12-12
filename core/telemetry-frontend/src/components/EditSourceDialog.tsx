import { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  FormError,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import {
  TelemetryApi,
  type SourceTypeDescriptor,
  type TelemetrySource,
} from "@checkstack/telemetry-common";
import {
  buildUpdatePayload,
  deriveInitialInterval,
  validateSourceEditor,
  type SourceEditorErrors,
  type SourceEditorValues,
} from "../lib/source-form.logic";
import { initialBindingSelection } from "../lib/binding-editor.logic";
import { BindingEditor } from "./BindingEditor";
import { SourceConfigFields } from "./SourceConfigFields";

export interface EditSourceDialogProps {
  descriptor: SourceTypeDescriptor;
  source: TelemetrySource;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function valuesFromSource({
  descriptor,
  source,
}: {
  descriptor: SourceTypeDescriptor;
  source: TelemetrySource;
}): SourceEditorValues {
  return {
    name: source.name,
    description: source.description ?? "",
    // Secret fields read back omitted; DynamicForm's keep-existing semantics
    // (fed `storedSecretFields`) treat a blank secret input as "keep".
    config: { ...source.config },
    intervalSeconds: deriveInitialInterval({ descriptor, source }),
    satelliteId: source.satelliteId,
    bindings: initialBindingSelection({ descriptor, source }),
  };
}

/**
 * Edit an existing source. The form is pre-filled; secret config fields read
 * back omitted and are marked keep-existing via `storedSecretFields`, so a
 * blank secret input keeps the stored value. Stream bindings are editable per
 * signal (a bound-but-no-longer-listable stream stays visible). The source type
 * itself is immutable (delete and recreate to change it).
 */
export function EditSourceDialog({
  descriptor,
  source,
  open,
  onOpenChange,
}: EditSourceDialogProps) {
  const client = usePluginClient(TelemetryApi);

  const [values, setValues] = useState<SourceEditorValues>(() =>
    valuesFromSource({ descriptor, source }),
  );
  const [errors, setErrors] = useState<SourceEditorErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [configValid, setConfigValid] = useState(true);

  // Reseed once when the dialog opens for this source; a background
  // react-query refetch of `source` while the dialog is open must not wipe
  // the user's in-progress edits.
  useSeedFormOnOpen(open, () => {
    setValues(valuesFromSource({ descriptor, source }));
    setErrors({});
    setSubmitted(false);
  });

  const updateMutation = client.updateSource.useGatedMutation({
    toast: { ok: "Source updated", fail: "Failed to update source" },
    gateInput: { id: source.id },
    onSuccess: () => {
      onOpenChange(false);
    },
  });

  // After the first save attempt, problems follow the edits live.
  const patchValues = (patch: Partial<SourceEditorValues>) =>
    setValues((prev) => {
      const next = { ...prev, ...patch };
      if (submitted) {
        setErrors(validateSourceEditor({ descriptor, values: next, configValid }));
      }
      return next;
    });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    const problems = validateSourceEditor({ descriptor, values, configValid });
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    updateMutation.mutate({
      id: source.id,
      body: buildUpdatePayload({ descriptor, values, source }),
    });
  };

  const saving = updateMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Edit {source.name}</DialogTitle>
          <DialogDescription>
            Update this {descriptor.displayName} source. Leave secret fields
            blank to keep their stored values.
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <SourceConfigFields
            descriptor={descriptor}
            values={values}
            onChange={patchValues}
            keepExistingSecretFields={source.storedSecretFields}
            sourceId={source.id}
            disabled={saving}
            errors={errors}
            onConfigValidChange={setConfigValid}
          />

          <div className="space-y-1.5">
            <BindingEditor
              descriptor={descriptor}
              selection={values.bindings}
              onChange={(bindings) => patchValues({ bindings })}
              bindingStreamNames={source.bindingStreamNames}
              disabled={saving}
            />
            {errors.bindings && <FormError>{errors.bindings}</FormError>}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
