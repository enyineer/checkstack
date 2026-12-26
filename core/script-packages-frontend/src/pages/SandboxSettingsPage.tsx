import React from "react";
import { CHANGES_SAVED } from "@checkstack/common";
import {
  readyData,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  ScriptPackagesApi,
  sandboxFormValueToPolicyInput,
  sandboxPolicyForm,
  sandboxPolicyToFormValue,
} from "@checkstack/script-packages-common";
import {
  QueryErrorState,
  SchemaForm,
  SettingsPageLayout,
  useEditorForm,
} from "@checkstack/ui";
import { DEFAULT_SANDBOX_FORM } from "./sandbox-settings.logic";

const TITLE = "Script safety";

const SettingsContent: React.FC = () => {
  const client = usePluginClient(ScriptPackagesApi);
  const saveMutation = client.setSandboxPolicy.useGatedMutation({
    toast: {
      ok: `${CHANGES_SAVED} Every server and every connected satellite uses them now.`,
      fail: "Could not save script safety",
    },
  });

  // gcTime 0: the form seeds once from this read (see query-invalidation). A
  // save invalidates it, so a fresh `dataUpdatedAt` seeds the form again.
  const policyRead = client.getSandboxPolicy.useGatedQuery(undefined, {
    gcTime: 0,
  });
  const policyUpdatedAt =
    policyRead.state === "ready" ? policyRead.dataUpdatedAt : 0;
  const { form, setForm, data: policy } = useEditorForm({
    data: readyData(policyRead),
    key: () => policyUpdatedAt,
    toForm: sandboxPolicyToFormValue,
    initial: DEFAULT_SANDBOX_FORM,
  });

  // A failed read must never open the form on its safe defaults: saving them
  // would replace what is stored.
  if (policyRead.state === "error") {
    return (
      <SettingsPageLayout title={TITLE}>
        <QueryErrorState
          error={policyRead.error}
          onRetry={() => void policyRead.refetch()}
          resource="script safety settings"
        />
      </SettingsPageLayout>
    );
  }
  const stored = policy ? sandboxPolicyToFormValue(policy) : undefined;

  return (
    <SettingsPageLayout
      title={TITLE}
      allowed={policyRead.state !== "denied"}
      loading={stored === undefined && policyRead.state !== "denied"}
    >
      {stored && (
        <SchemaForm
          form={sandboxPolicyForm}
          value={form}
          onValueChange={setForm}
          initialValue={stored}
          onDiscard={() => setForm(stored)}
          idPrefix="sandbox"
          card
          requireChanges
          onSubmit={async (parsed) => {
            await saveMutation.mutateAsync(sandboxFormValueToPolicyInput(parsed));
          }}
        />
      )}
    </SettingsPageLayout>
  );
};

/**
 * Settings > Script packages > Script safety: the one policy that says what
 * every script may do. Gated by its own `script-sandbox.manage` permission.
 */
export const SandboxSettingsPage = wrapInSuspense(SettingsContent);
