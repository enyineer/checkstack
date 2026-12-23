import React, { useState } from "react";
import { useNavigate } from "react-router";
import { resolveRoute, type ConnectionTestResult } from "@checkstack/common";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  SecretsApi,
  secretsContract,
  secretsRoutes,
  type BackendConfigDto,
} from "@checkstack/secrets-common";
import {
  Checkbox,
  ConnectorSetupLayout,
  EditorSection,
  LoadingSpinner,
  PageLayout,
  QueryErrorState,
  applySchemaDefaults,
  configSaveErrors,
  prepareConfigSubmit,
  useConnectorSetup,
  useUnsavedChangesGuard,
  type EditorSectionDef,
  type FieldErrorMap,
  type JsonSchema,
  Label,
} from "@checkstack/ui";
import {
  BACKEND_FIELD_PREFIX,
  BACKEND_SETUP_PREFIX,
  BACKEND_SWITCH_ANCHOR,
  BACKEND_SWITCH_SECTION,
  EMPTY_BACKEND_SCHEMA,
  backendEditorSeed,
  backendSaveBar,
  backendSetupDirty,
  backendTypeOptions,
  shouldSendConfig,
  switchIssues,
  switchPlan,
} from "../components/backendSetup.logic";

const secretsHome = () => resolveRoute(secretsRoutes.routes.home);

const SWITCH_SECTIONS: ReadonlyArray<EditorSectionDef> = [
  { id: BACKEND_SWITCH_SECTION, title: "Switch" },
];

/**
 * Choose and set up where secret values are kept
 * (`/settings/secrets/backend/setup`): the local encrypted store or an
 * external secret store. Type (the backends, the active one badged), the
 * chosen backend's settings, a connection test of the draft, and, when you
 * pick another backend, a Switch section that says what happens to existing
 * secrets and needs your confirmation before it saves.
 */
export const BackendSetupPage: React.FC = () => {
  const client = usePluginClient(SecretsApi);
  const accessApi = useApi(accessApiRef);
  const gate = accessApi.useProcedureAccess(secretsContract.setBackendConfig);
  // `gcTime: 0`: the form seeds its draft from this read once, so a cached
  // pre-save copy must never race that seed when the page is reopened.
  const configRead = client.getBackendConfig.useGatedQuery(undefined, { gcTime: 0 });
  const secretsRead = client.listSecrets.useGatedQuery();
  const config = readyData(configRead);
  const secretCount = readyData(secretsRead)?.length;

  const title = "Storage backend";
  if (configRead.state === "error") {
    return (
      <PageLayout title={title} allowed={gate.allowed} loading={gate.loading}>
        <QueryErrorState
          error={configRead.error}
          resource="the storage backend"
          onRetry={() => void configRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (gate.loading || config === undefined) {
    return (
      <PageLayout title={title} loading allowed={gate.allowed}>
        <LoadingSpinner />
      </PageLayout>
    );
  }
  return (
    <BackendSetupForm
      config={config}
      {...(secretCount === undefined ? {} : { secretCount })}
      allowed={gate.allowed}
    />
  );
};

/** The setup form, mounted once the config is ready (so it seeds once). */
const BackendSetupForm: React.FC<{
  config: BackendConfigDto;
  secretCount?: number;
  allowed: boolean;
}> = ({ config, secretCount, allowed }) => {
  const navigate = useNavigate();
  const client = usePluginClient(SecretsApi);

  /** A backend's draft: its stored values with the form's defaults filled in. */
  const seedFor = (backendId: string) => {
    const seed = backendEditorSeed({ config, backendId });
    const schema = seed.backend?.configSchema as JsonSchema | undefined;
    return {
      backend: seed.backend,
      schema,
      keptSecrets: seed.keptSecrets,
      values: schema ? applySchemaDefaults({ schema, value: seed.values }).value : {},
    };
  };
  const [initial, setInitial] = useState(() => seedFor(config.activeBackend));

  const [typeId, setTypeId] = useState(config.activeBackend);
  const [value, setValue] = useState<Record<string, unknown>>(initial.values);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [tested, setTested] = useState<{ key: string; result: ConnectionTestResult }>();

  const seed = seedFor(typeId);
  const schema = seed.schema ?? EMPTY_BACKEND_SCHEMA;
  const plan = switchPlan({
    config,
    targetId: typeId,
    ...(secretCount === undefined ? {} : { secretCount }),
  });
  const dirty = backendSetupDirty({
    activeBackend: config.activeBackend,
    typeId,
    initial: initial.values,
    value,
  });

  const setup = useConnectorSetup({
    prefix: BACKEND_SETUP_PREFIX,
    mode: "create",
    schema,
    value,
    keptSecrets: seed.keptSecrets,
    idPrefix: BACKEND_FIELD_PREFIX,
    typeId,
    ...(plan.switching ? { extraSections: SWITCH_SECTIONS } : {}),
    extraIssues: switchIssues({ plan, confirmed }),
    hasTest: true,
  });

  const guard = useUnsavedChangesGuard({
    dirty,
    prompt: {
      title: "Discard unsaved changes?",
      description: "You have unsaved changes to the storage backend. Leaving now discards them.",
      confirmLabel: "Discard changes",
    },
  });

  const pickType = (id: string) => {
    if (id === typeId) return;
    setTypeId(id);
    setValue(seedFor(id).values);
    setFieldErrors({});
    setFormError(undefined);
    setConfirmed(false);
    setFormKey((key) => key + 1);
  };
  const discard = () => {
    setTypeId(config.activeBackend);
    setValue(initial.values);
    setFieldErrors({});
    setFormError(undefined);
    setConfirmed(false);
    setFormKey((key) => key + 1);
  };
  const leave = async () => {
    if (await guard.confirmDiscard()) void navigate(secretsHome());
  };

  // The test result belongs to the draft it ran on; any edit clears it.
  const resetKey = JSON.stringify({ typeId, value });
  const lastTest = tested?.key === resetKey ? tested.result : undefined;

  const testMutation = client.testBackend.useGatedMutation();
  const onTest = async (): Promise<ConnectionTestResult> => {
    let draft: Record<string, unknown> | undefined;
    if (seed.schema) {
      const prepared = prepareConfigSubmit({
        schema: seed.schema,
        value,
        keepExistingSecretFields: seed.keptSecrets,
      });
      if (!prepared.ok) {
        setFieldErrors(prepared.errors);
        return { ok: false, message: "Fix the highlighted settings, then test again." };
      }
      draft = prepared.config;
    }
    let outcome: ConnectionTestResult;
    try {
      outcome = await testMutation.mutateAsync({
        backend: typeId,
        ...(draft ? { config: draft } : {}),
      });
    } catch (error) {
      const { fieldErrors: mapped, message } = configSaveErrors({
        schema,
        error,
        fallback: "The connection test failed.",
      });
      setFieldErrors(mapped);
      outcome = {
        ok: false,
        message: message ?? "Fix the highlighted settings, then test again.",
      };
    }
    setTested({ key: resetKey, result: outcome });
    return outcome;
  };

  const setMutation = client.setBackendConfig.useGatedMutation({
    toast: { ok: "Storage backend saved" },
    onSuccess: async () => {
      guard.markSaved();
      // Record a check of the new active backend so the status strip shows
      // how it is doing; a failed check is shown there, it does not undo the save.
      try {
        await testMutation.mutateAsync({});
      } catch {
        // The strip falls back to "Not checked yet".
      }
      void navigate(secretsHome());
    },
    onError: (error) => {
      const { fieldErrors: mapped, message } = configSaveErrors({
        schema,
        error,
        fallback: "Saving the storage backend failed.",
      });
      setFieldErrors(mapped);
      setFormError(message);
    },
  });

  const save = () => {
    setFormError(undefined);
    let draft: Record<string, unknown> | undefined;
    if (seed.schema && shouldSendConfig({ backend: seed.backend, dirty })) {
      const prepared = prepareConfigSubmit({
        schema: seed.schema,
        value,
        keepExistingSecretFields: seed.keptSecrets,
      });
      if (!prepared.ok) {
        setFieldErrors(prepared.errors);
        return;
      }
      draft = prepared.config;
    }
    setFieldErrors({});
    setMutation.mutate({ activeBackend: typeId, ...(draft ? { config: draft } : {}) });
  };

  const bar = backendSaveBar({ plan, activeLabel: seed.backend?.label ?? "Unknown backend", tested: lastTest });
  const noSettings = seed.schema === undefined;

  return (
    <ConnectorSetupLayout
      title="Storage backend"
      subtitle="Where secret values are kept: the local encrypted store or an external secret store."
      allowed={allowed}
      loading={false}
      setup={setup}
      type={{
        options: backendTypeOptions({ config }),
        value: typeId,
        onValueChange: pickType,
        ariaLabel: "Storage backend",
        description:
          "Pick the active backend to edit its settings, or pick another one to switch to it.",
      }}
      form={{
        schema,
        value,
        onValueChange: (next) => {
          setValue(next);
          setFormError(undefined);
        },
        onDefaultsFilled: (fill) => {
          setValue(fill);
          // The baseline belongs to the active backend, not to one you look at.
          if (typeId === config.activeBackend) {
            setInitial((previous) => ({ ...previous, values: fill(previous.values) }));
          }
        },
        errors: fieldErrors,
        idPrefix: BACKEND_FIELD_PREFIX,
        keptSecrets: seed.keptSecrets,
        resetKey: `${typeId}:${formKey}`,
      }}
      test={{
        onTest,
        resetKey,
        disabled: setup.issues.some((issue) => issue.section !== BACKEND_SWITCH_SECTION),
        disabledReason: "Fix the settings above before testing.",
        description: noSettings
          ? "Checks that this backend is ready to store secrets."
          : "Connect with the settings above, without saving them. Credentials you leave blank use the stored ones.",
        idleHint: "Not tested yet. You can save without testing.",
      }}
      formError={formError}
      saveBar={{
        dirty,
        requireChanges: true,
        pending: setMutation.isPending,
        createLabel: plan.switching ? `Switch to ${plan.toLabel}` : "Save settings",
        summary: bar.summary,
        ...(bar.warning ? { warning: bar.warning } : {}),
        onSave: save,
        onDiscard: discard,
        onCancel: () => void leave(),
      }}
    >
      {plan.switching && (
        <EditorSection
          {...setup.editor.sectionProps(BACKEND_SWITCH_SECTION)}
          description="What happens to the secrets you have now."
          summary={confirmed ? "Switch confirmed" : "Needs your confirmation"}
        >
          <div className="space-y-3 text-sm">
            {plan.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            <Label htmlFor={BACKEND_SWITCH_ANCHOR} className="font-normal leading-normal flex items-start gap-3">
              <Checkbox
                id={BACKEND_SWITCH_ANCHOR}
                checked={confirmed}
                onCheckedChange={setConfirmed}
              />
              <span>{plan.confirmLabel}</span>
            </Label>
          </div>
        </EditorSection>
      )}
    </ConnectorSetupLayout>
  );
};
