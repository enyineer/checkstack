import React, { useCallback, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { resolveRoute, CHANGES_SAVED } from "@checkstack/common";
import {
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authContract, authRoutes } from "@checkstack/auth-common";
import {
  NotFound,
  ConnectorSetupLayout,
  CopyableValue,
  EditorSection,
  type FieldErrorMap,
  LoadingSpinner,
  MarkdownBlock,
  PageLayout,
  QueryErrorState,
  type OptionsResolver,
  applySchemaDefaults,
  configSaveErrors,
  editorSectionAnchor,
  prepareConfigSubmit,
  useConnectorSetup,
  useUnsavedChangesGuard,
  FactList,
} from "@checkstack/ui";
import type { AuthStrategy } from "../api";
import {
  BEFORE_YOU_START_SECTION,
  SIGN_IN_METHOD_EDITOR_PREFIX,
  SIGN_IN_METHOD_FIELD_PREFIX,
  lockoutMessageOf,
  strategyNeverSaved,
  strategyKeptSecrets,
  strategyDraftDirty,
  strategyHasSettings,
  strategySaveSummary,
  strategyStatusDescription,
  testResetKey,
} from "./sign-in-method-setup.logic";

/** Where the page returns to: Settings > Sign-in > Sign-in methods. */
const strategiesPath = () =>
  resolveRoute(authRoutes.routes.signInSection, { section: "strategies" });

/**
 * Set up one sign-in method on its own page
 * (`/settings/sign-in/strategy/:strategyId`). Top to bottom: what to register
 * at the identity provider first, the method's own settings, a test you can run
 * before saving, and the switch that turns it on. The method, its settings and
 * its test all come from the server, so the page, the API and the AI tools
 * check the same things.
 */
export const SignInMethodSetupPage: React.FC = () => {
  const { strategyId = "" } = useParams<{ strategyId: string }>();
  const client = usePluginClient(AuthApi);
  // `gcTime: 0`: the page seeds its draft from this read once, so a cached
  // pre-save copy must never race that seed when the page is reopened.
  const strategiesRead = client.getStrategies.useGatedQuery({}, { gcTime: 0 });
  const strategies = readyData(strategiesRead);
  const strategy = strategies?.find((entry) => entry.id === strategyId);
  const accessApi = useApi(accessApiRef);
  const gate = accessApi.useProcedureAccess(authContract.updateStrategy);

  useBreadcrumbLabel({ routeId: "auth.strategyEdit", label: strategy?.label });

  const title = "Sign-in method";
  if (strategiesRead.state === "error") {
    return (
      <PageLayout maxWidth="full" title={title} allowed={gate.allowed} loading={gate.loading}>
        <QueryErrorState
          error={strategiesRead.error}
          resource="sign-in methods"
          onRetry={() => void strategiesRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (gate.loading || (strategies === undefined && strategiesRead.state !== "denied")) {
    return (
      <PageLayout maxWidth="full" title={title} loading allowed={gate.allowed}>
        <LoadingSpinner />
      </PageLayout>
    );
  }
  if (!strategy) {
    return (
      <NotFound
        subject="sign-in method"
        backTo={{ label: "sign-in methods", to: strategiesPath() }}
      />
    );
  }
  return <SignInMethodSetupForm strategy={strategy as AuthStrategy} allowed={gate.allowed} />;
};

/** The page itself, mounted once its data is ready (so it seeds once). */
const SignInMethodSetupForm: React.FC<{ strategy: AuthStrategy; allowed: boolean }> = ({
  strategy,
  allowed,
}) => {
  const navigate = useNavigate();
  const client = usePluginClient(AuthApi);
  const hasSettings = strategyHasSettings({ strategy });
  // Edit: a blank secret keeps the stored one. A method that was never saved
  // has nothing stored to keep, so its blank secrets stay as they are.
  const keptSecrets = useMemo(
    () => strategyKeptSecrets({ strategy }),
    [strategy],
  );

  // The draft starts from the stored settings with the schema's defaults
  // filled in, so an untouched page is not dirty.
  const [initial, setInitial] = useState(() => ({
    enabled: strategy.enabled,
    config: hasSettings
      ? applySchemaDefaults({ schema: strategy.configSchema, value: strategy.config ?? {} }).value
      : {},
  }));
  const [config, setConfig] = useState<Record<string, unknown>>(initial.config);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string>();
  // Remount the section forms on a discard, so defaults re-seed.
  const [formKey, setFormKey] = useState(0);

  // Group mapping picks Checkstack roles. Picker options only: none until read.
  const rolesData = readyData(client.getRoles.useGatedQuery({}));
  const roleOptions: OptionsResolver = useCallback(
    async () => (rolesData ?? []).map((role) => ({ value: role.id, label: role.name })),
    [rolesData],
  );
  const optionsResolvers = useMemo(() => ({ roleOptions }), [roleOptions]);

  // Says nothing until it is read: never claim registration is off by mistake.
  const registration = readyData(client.getRegistrationStatus.useGatedQuery({}));

  const hasBefore = strategy.setupUrls.length > 0 || Boolean(strategy.adminInstructions);
  const leadSections = useMemo(
    () => (hasBefore ? [{ id: BEFORE_YOU_START_SECTION, title: "Before you start" }] : undefined),
    [hasBefore],
  );
  const setup = useConnectorSetup({
    prefix: SIGN_IN_METHOD_EDITOR_PREFIX,
    mode: "edit",
    schema: hasSettings ? strategy.configSchema : undefined,
    value: config,
    stored: initial.config,
    keptSecrets,
    idPrefix: SIGN_IN_METHOD_FIELD_PREFIX,
    typeId: strategy.id,
    ...(leadSections ? { leadSections } : {}),
    hasTest: strategy.testable,
    hasStatus: true,
  });

  const draftDirty = strategyDraftDirty({ initial, value: { enabled, config } });
  // A method that was never saved has defaults to save even when untouched.
  const dirty = draftDirty || strategyNeverSaved({ strategy });
  const guard = useUnsavedChangesGuard({ dirty: draftDirty });

  const onSaved = () => {
    guard.markSaved();
    void navigate(strategiesPath());
  };
  const onFailed = (error: unknown) => {
    const lockout = lockoutMessageOf({ error });
    if (lockout) {
      // The guard's explanation is long and about the switch: show it whole
      // and take the admin to the switch.
      setFieldErrors({});
      setFormError(`This would lock everyone out. ${lockout}`);
      setup.editor.setExpanded("status", true);
      setup.editor.jumpTo(
        editorSectionAnchor({ prefix: SIGN_IN_METHOD_EDITOR_PREFIX, section: "status" }),
      );
      return;
    }
    const { fieldErrors: mapped, message } = configSaveErrors({
      schema: strategy.configSchema,
      error,
      fallback: "Saving the sign-in method failed.",
    });
    setFieldErrors(mapped);
    setFormError(message);
  };
  const updateMutation = client.updateStrategy.useGatedMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const testMutation = client.testStrategy.useGatedMutation();

  const save = () => {
    setFormError(undefined);
    if (!hasSettings) {
      updateMutation.mutate({ id: strategy.id, enabled });
      return;
    }
    const prepared = prepareConfigSubmit({
      schema: strategy.configSchema,
      value: config,
      stored: initial.config,
      keepExistingSecretFields: keptSecrets,
    });
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      return;
    }
    setFieldErrors({});
    updateMutation.mutate({ id: strategy.id, enabled, config: prepared.config });
  };

  const runTest = async () => {
    const prepared = hasSettings
      ? prepareConfigSubmit({
          schema: strategy.configSchema,
          value: config,
          stored: initial.config,
          keepExistingSecretFields: keptSecrets,
        })
      : { ok: true as const, config: {} };
    if (!prepared.ok) {
      throw new Error("Fix the settings above before testing.");
    }
    return testMutation.mutateAsync({ id: strategy.id, config: prepared.config });
  };

  const leave = async () => {
    if (await guard.confirmDiscard()) void navigate(strategiesPath());
  };
  const discard = () => {
    setConfig(initial.config);
    setEnabled(initial.enabled);
    setFieldErrors({});
    setFormError(undefined);
    setFormKey((key) => key + 1);
  };

  const testPanel = {
    onTest: runTest,
    resetKey: testResetKey({ enabled, config }),
    disabled: setup.issues.length > 0 || !testMutation.allowed,
    disabledReason: testMutation.allowed
      ? "Fix the settings above before testing."
      : "You cannot test sign-in methods.",
    description: `Try these settings against ${strategy.label} without saving them. A secret you left blank uses the stored one.`,
    idleHint: "Nothing is saved or changed by a test.",
  };

  return (
    <ConnectorSetupLayout
      title={strategy.label}
      subtitle={`Sign-in method${strategy.description ? `. ${strategy.description}` : ""}`}
      allowed={allowed}
      loading={false}
      setup={setup}
      lead={
        hasBefore ? (
          <EditorSection
            {...setup.editor.sectionProps(BEFORE_YOU_START_SECTION)}
            description={`What to prepare in ${strategy.label} and what to register there.`}
            summary={
              strategy.setupUrls.length > 0
                ? `${strategy.setupUrls.length} ${strategy.setupUrls.length === 1 ? "URL" : "URLs"} to register`
                : "Setup steps"
            }
          >
            <BeforeYouStart strategy={strategy} />
          </EditorSection>
        ) : undefined
      }
      form={{
        schema: strategy.configSchema,
        value: config,
        onValueChange: setConfig,
        onDefaultsFilled: (fill) => {
          setConfig(fill);
          setInitial((previous) => ({ ...previous, config: fill(previous.config) }));
        },
        idPrefix: SIGN_IN_METHOD_FIELD_PREFIX,
        errors: fieldErrors,
        optionsResolvers,
        keptSecrets,
        resetKey: formKey,
      }}
      {...(strategy.testable ? { test: testPanel } : {})}
      status={{
        enabled,
        onEnabledChange: setEnabled,
        label: `Let people sign in with ${strategy.label}`,
        description: strategyStatusDescription({
          displayName: strategy.label,
          newcomersRefused:
            !strategy.requiresManualRegistration && registration?.allowRegistration === false,
        }),
        disabled: !allowed,
      }}
      {...(formError ? { formError } : {})}
      saveBar={{
        dirty,
        pending: updateMutation.isPending,
        summary: [
          strategySaveSummary({
            displayName: strategy.label,
            enabled,
            wasEnabled: initial.enabled,
          }),
        ],
        onSave: save,
        onDiscard: discard,
        onCancel: () => void leave(),
      }}
    />
  );
};

/** The IdP-side setup: the URLs to register (each with a copy button), then the steps. */
const BeforeYouStart: React.FC<{ strategy: AuthStrategy }> = ({ strategy }) => (
  <div className="space-y-4">
    {strategy.setupUrls.length > 0 && (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Register {strategy.setupUrls.length === 1 ? "this URL" : "these URLs"} in {strategy.label}:
        </p>
        <FactList
          layout="stacked"
          facts={strategy.setupUrls.map((entry) => ({
            key: entry.id,
            label: <span className="text-sm font-medium text-foreground">{entry.label}</span>,
            value: (
              <div className="space-y-1">
                <CopyableValue value={entry.url} noun={entry.label} />
                {entry.description && (
                  <p className="text-xs text-muted-foreground">{entry.description}</p>
                )}
              </div>
            ),
          }))}
        />
      </div>
    )}
    {strategy.adminInstructions && (
      <MarkdownBlock size="sm">{strategy.adminInstructions}</MarkdownBlock>
    )}
  </div>
);
