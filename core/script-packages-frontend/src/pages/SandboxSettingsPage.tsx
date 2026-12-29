import React, { useMemo, useState } from "react";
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
  type SandboxPolicyFormValue,
} from "@checkstack/script-packages-common";
import {
  QueryErrorState,
  SchemaForm,
  SettingsPageLayout,
  followLoaded,
  useInitOnceForKey,
} from "@checkstack/ui";

const TITLE = "Script safety";

const SettingsContent: React.FC = () => {
  const client = usePluginClient(ScriptPackagesApi);
  const saveMutation = client.setSandboxPolicy.useGatedMutation({
    toast: {
      ok: `${CHANGES_SAVED} Every server and every connected satellite uses them now.`,
      fail: "Could not save script safety",
    },
  });

  // gcTime 0: the form never opens on an old cached policy (see
  // query-invalidation).
  const policyRead = client.getSandboxPolicy.useGatedQuery(undefined, {
    gcTime: 0,
    keepOnError: true,
  });
  const policy = readyData(policyRead);
  const stored = useMemo(
    () => (policy ? sandboxPolicyToFormValue(policy) : undefined),
    [policy],
  );
  const [form, setForm] = useState<SandboxPolicyFormValue | undefined>();
  const [seen, setSeen] = useState<SandboxPolicyFormValue | undefined>();
  useInitOnceForKey({
    value: stored,
    // By content: the read also runs again in the background, for example when a
    // package security check finishes or the network is back, and that must not
    // throw away what the person is typing.
    key: useMemo(() => JSON.stringify(stored), [stored]),
    onInit: (next) => {
      setForm(form && seen ? followLoaded({ draft: form, before: seen, next }) : next);
      setSeen(next);
    },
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

  return (
    <SettingsPageLayout
      title={TITLE}
      allowed={policyRead.state !== "denied"}
      loading={form === undefined && policyRead.state !== "denied"}
    >
      {stored && form && (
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
            const saved = await saveMutation.mutateAsync(
              sandboxFormValueToPolicyInput(parsed),
            );
            // The server tidies what was typed (the address list, for example).
            setForm(sandboxPolicyToFormValue(saved));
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
