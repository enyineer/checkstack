import React, { useState } from "react";
import {
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import { GitOpsApi } from "@checkstack/gitops-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DynamicForm,
  type FieldErrorMap,
  FormError,
  Label,
  LoadingSpinner,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import {
  prepareProviderConfig,
  providerInitialConfig,
  providerKeptSecrets,
  providerSaveErrors,
  type EditableProvider,
} from "./providerEditor.logic";

interface ProviderEditorProps {
  open: boolean;
  onClose: () => void;
  /** The provider to edit; omitted to add one. */
  provider?: EditableProvider;
}

/**
 * Add or edit a repository provider. The provider types and their fields come
 * from the server (`listProviderTypes`): each type contributes its own config
 * form, so the editor, the API and the AI propose tools validate the same way.
 */
export const ProviderEditor: React.FC<ProviderEditorProps> = ({ open, onClose, provider }) => {
  const client = usePluginClient(GitOpsApi);
  const typesRead = client.listProviderTypes.useGatedQuery({}, { enabled: open });
  // Form options only; the not-ready states are rendered explicitly below.
  const types = readyData(typesRead);

  const [typeId, setTypeId] = useState<string | undefined>(provider?.type);
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string>();
  const [submitted, setSubmitted] = useState(false);
  // Remount the form per opening and per type, so defaults re-seed.
  const [formKey, setFormKey] = useState(0);

  useSeedFormOnOpen(open, () => {
    setTypeId(provider?.type);
    setConfig(providerInitialConfig({ provider }));
    setFieldErrors({});
    setFormError(undefined);
    setSubmitted(false);
    setFormKey((key) => key + 1);
  });

  const activeTypeId = typeId ?? types?.[0]?.id;
  const activeType = types?.find((type) => type.id === activeTypeId);
  const schema = activeType?.configSchema;
  const keepExistingSecretFields = providerKeptSecrets({ provider });

  const onSaved = () => onClose();
  const onFailed = (error: unknown) => {
    if (!schema) return;
    const { fieldErrors: mapped, message } = providerSaveErrors({ schema, error });
    setFieldErrors(mapped);
    setFormError(message);
  };
  const createMutation = client.createProvider.useMutation({
    toast: { ok: "Provider added" },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const updateMutation = client.updateProvider.useMutation({
    toast: { ok: "Provider updated" },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const saving = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setFormError(undefined);
    if (!schema || !activeTypeId) {
      setFormError("Choose a provider type.");
      return;
    }
    const prepared = prepareProviderConfig({ schema, value: config, keepExistingSecretFields });
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      setFormError("Fix the highlighted fields.");
      return;
    }
    setFieldErrors({});
    if (provider) {
      updateMutation.mutate({ id: provider.id, config: prepared.config });
    } else {
      createMutation.mutate({ type: activeTypeId, config: prepared.config });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent size="default">
        <form onSubmit={handleSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>{provider ? "Edit provider" : "Add provider"}</DialogTitle>
            <DialogDescription className="sr-only">
              {provider
                ? "Change the repository, access and sync settings of this provider"
                : "Connect a repository that Checkstack syncs GitOps files from"}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {typesRead.state === "error" ? (
              <QueryErrorState
                error={typesRead.error}
                resource="provider types"
                onRetry={() => void typesRead.refetch()}
              />
            ) : typesRead.state === "denied" ? (
              <p className="text-sm text-muted-foreground">
                You do not have access to the provider types.
              </p>
            ) : types === undefined ? (
              <LoadingSpinner />
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="provider-type">Provider type</Label>
                  <Select
                    value={activeTypeId}
                    onValueChange={(next) => {
                      setTypeId(next);
                      setConfig({});
                      setFieldErrors({});
                      setFormKey((key) => key + 1);
                    }}
                    disabled={provider !== undefined}
                  >
                    <SelectTrigger id="provider-type">
                      <SelectValue placeholder="Choose a provider type" />
                    </SelectTrigger>
                    <SelectContent>
                      {types.map((type) => (
                        <SelectItem key={type.id} value={type.id}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {activeType?.description && (
                    <p className="text-xs text-muted-foreground">{activeType.description}</p>
                  )}
                </div>
                {schema && (
                  <DynamicForm
                    key={`${activeTypeId}-${formKey}`}
                    schema={schema}
                    value={config}
                    onChange={(next) => {
                      setConfig(next);
                      // After a failed save, keep the inline errors in step with the edits.
                      if (submitted) {
                        const prepared = prepareProviderConfig({
                          schema,
                          value: next,
                          keepExistingSecretFields,
                        });
                        setFieldErrors(prepared.ok ? {} : prepared.errors);
                      }
                    }}
                    showInlineErrors
                    fieldErrors={fieldErrors}
                    keepExistingSecretFields={keepExistingSecretFields}
                  />
                )}
              </>
            )}
            <FormError>{formError}</FormError>
          </div>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !schema}>
              {provider ? "Save changes" : "Add provider"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
