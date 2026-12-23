import React from "react";
import {
  usePluginClient,
  accessApiRef,
  readyData,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  ScriptPackagesApi,
  scriptSandboxAccess,
  sandboxFormValueToPolicyInput,
  sandboxPolicyForm,
  sandboxPolicyToFormValue,
} from "@checkstack/script-packages-common";
import {
  SettingsPageLayout,
  Alert,
  AlertTitle,
  AlertDescription,
  LoadingSpinner,
  QueryErrorState,
  SchemaForm,
  useEditorForm,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import { DEFAULT_SANDBOX_FORM } from "./sandbox-settings.logic";

const SettingsContent: React.FC = () => {
  const client = usePluginClient(ScriptPackagesApi);
  const accessApi = useApi(accessApiRef);
  const { allowed, loading: accessLoading } = accessApi.useAccess(
    scriptSandboxAccess.manage,
  );

  const setMutation = client.setSandboxPolicy.useMutation();

  // Seeded once per persisted version. The mutation invalidates the query on
  // success, so a fresh `dataUpdatedAt` re-seeds the form. Until the query
  // resolves the editor holds the fail-closed seed default.
  // gcTime 0: the form seeds once from this read (see query-invalidation).
  const policyRead = client.getSandboxPolicy.useGatedQuery(undefined, {
    gcTime: 0,
  });
  const policyUpdatedAt =
    policyRead.state === "ready" ? policyRead.dataUpdatedAt : 0;
  const {
    form,
    setForm,
    data: policy,
  } = useEditorForm({
    data: readyData(policyRead),
    key: () => policyUpdatedAt,
    toForm: sandboxPolicyToFormValue,
    initial: DEFAULT_SANDBOX_FORM,
  });
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  if (accessLoading) return <LoadingSpinner />;
  if (!allowed) {
    return (
      <SettingsPageLayout title="Script sandbox" allowed={false} loading={false}>
        {null}
      </SettingsPageLayout>
    );
  }

  if (policyRead.state === "denied") {
    return (
      <SettingsPageLayout title="Script sandbox" allowed={false} loading={false}>
        {null}
      </SettingsPageLayout>
    );
  }
  // A failed read must never open the editor on the fail-closed seed: saving
  // it would overwrite the stored policy with the default.
  if (policyRead.state === "error") {
    return (
      <SettingsPageLayout title="Script sandbox">
        <QueryErrorState
          error={policyRead.error}
          onRetry={() => void policyRead.refetch()}
          resource="the sandbox policy"
        />
      </SettingsPageLayout>
    );
  }
  // Wait for the durable policy before showing the editor so a stored custom
  // policy never flashes the fail-closed seed.
  if (policyRead.state !== "ready") return <LoadingSpinner />;

  const stored = policy ? sandboxPolicyToFormValue(policy) : DEFAULT_SANDBOX_FORM;

  return (
    <SettingsPageLayout title="Script sandbox">
      <div className="space-y-6">
        {error && (
          <Alert variant="error">
            <AlertTitle>Something went wrong</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {saved && (
          <Alert variant="success">
            <AlertTitle>Saved</AlertTitle>
            <AlertDescription>
              The script sandbox policy was updated. It applies to every script
              Checkstack runs, and connected satellites receive it right away.
            </AlertDescription>
          </Alert>
        )}

        <SchemaForm
          form={sandboxPolicyForm}
          value={form}
          onChange={(next) => {
            setSaved(false);
            setForm(next);
          }}
          initialValue={stored}
          onDiscard={() => setForm(stored)}
          idPrefix="sandbox"
          card
          submitLabel="Save policy"
          onSubmit={async (parsed) => {
            setError(null);
            setSaved(false);
            try {
              await setMutation.mutateAsync(sandboxFormValueToPolicyInput(parsed));
              setSaved(true);
            } catch (error_) {
              setError(extractErrorMessage(error_));
              throw error_;
            }
          }}
        />
      </div>
    </SettingsPageLayout>
  );
};

/**
 * Admin Settings -> Script Sandbox page. Edits the single, cluster-wide global
 * script-sandbox policy. Gated by the dedicated `script-sandbox.manage`
 * permission (distinct from `script-packages.manage`).
 */
export const SandboxSettingsPage = wrapInSuspense(SettingsContent);
