import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { resolveRoute } from "@checkstack/common";
import {
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  NotificationApi,
  notificationContract,
  notificationRoutes,
} from "@checkstack/notification-common";
import {
  ConnectorSetupLayout,
  CopyableValue,
  DynamicForm,
  EditorSection,
  type ConnectionTestResult,
  type FieldErrorMap,
  type JsonSchema,
  LoadingSpinner,
  MarkdownBlock,
  PageLayout,
  QueryErrorState,
  applySchemaDefaults,
  prepareConfigSubmit,
  useConnectorSetup,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import { ChannelIdentityAdminPanel } from "../components/ChannelIdentityAdminPanel";
import {
  CHANNEL_EDITOR_PREFIX,
  CHANNEL_FIELD_PREFIX,
  CHANNEL_GUIDE_SECTION,
  CHANNEL_LAYOUT_FIELD_PREFIX,
  CHANNEL_LAYOUT_SECTION,
  CHANNEL_PEOPLE_SECTION,
  channelDraftDirty,
  channelKeptSecrets,
  channelSaveErrors,
  channelSaveSummary,
  channelTestDisabledReason,
  channelTestHint,
  channelTestInput,
  hasConfigFields,
  layoutSummary,
  type DeliveryStrategy,
} from "../components/deliveryChannels.logic";

/** The channel list, where the setup page returns to. */
const routingPath = () => resolveRoute(notificationRoutes.routes.routing);

/**
 * Set up one delivery channel on its own page
 * (`/settings/notification-routing/channel/:strategyId`), below Notification
 * routing in the breadcrumbs: the channel's settings in their sections, a test
 * that sends you a message with the draft, and the on/off switch. The set of
 * channels is fixed by the installed plugins, so there is no type picker: the
 * list is the choice.
 */
export const DeliveryChannelSetupPage: React.FC = () => {
  const { strategyId = "" } = useParams<{ strategyId: string }>();
  const client = usePluginClient(NotificationApi);
  // `gcTime: 0`: the page seeds its draft from this read once, so a cached
  // pre-save copy must never race that seed when the page is reopened.
  const strategiesRead = client.getDeliveryStrategies.useGatedQuery({}, { gcTime: 0 });
  const strategies = readyData(strategiesRead) as DeliveryStrategy[] | undefined;
  const strategy = strategies?.find((entry) => entry.qualifiedId === strategyId);

  const accessApi = useApi(accessApiRef);
  const gate = accessApi.useProcedureAccess(notificationContract.updateDeliveryStrategy);
  useBreadcrumbLabel({ routeId: "notification.channelSetup", label: strategy?.displayName });

  const title = strategy?.displayName ?? "Delivery channel";
  if (strategiesRead.state === "error") {
    return (
      <PageLayout title={title} allowed={gate.allowed}>
        <QueryErrorState
          error={strategiesRead.error}
          resource="delivery channels"
          onRetry={() => void strategiesRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (gate.loading || strategies === undefined) {
    return (
      <PageLayout title={title} loading allowed={gate.allowed}>
        <LoadingSpinner />
      </PageLayout>
    );
  }
  if (!strategy) {
    return (
      <PageLayout
        title="Channel not found"
        subtitle="The requested delivery channel could not be found."
        allowed={gate.allowed}
      >
        <p className="py-12 text-center text-muted-foreground">
          It may belong to a plugin that is no longer installed.
        </p>
      </PageLayout>
    );
  }
  return <ChannelSetupForm strategy={strategy} allowed={gate.allowed} />;
};

/** The page itself, mounted once its data is ready (so it seeds once). */
const ChannelSetupForm: React.FC<{
  strategy: DeliveryStrategy;
  allowed: boolean;
}> = ({ strategy, allowed }) => {
  const navigate = useNavigate();
  const client = usePluginClient(NotificationApi);

  const schema = strategy.configSchema as unknown as JsonSchema;
  const layoutSchema = strategy.layoutConfigSchema as unknown as JsonSchema | undefined;
  const keptSecrets = useMemo(() => channelKeptSecrets({ strategy }), [strategy]);
  const hasFields = hasConfigFields({ strategy });

  // The draft starts from the stored settings with the schema defaults filled
  // in, so an untouched page is not dirty.
  const [initial, setInitial] = useState(() => ({
    config: applySchemaDefaults({ schema, value: strategy.config ?? {} }).value,
    layout: layoutSchema
      ? applySchemaDefaults({ schema: layoutSchema, value: strategy.layoutConfig ?? {} }).value
      : {},
    enabled: strategy.enabled,
  }));
  const [config, setConfig] = useState(initial.config);
  const [layout, setLayout] = useState(initial.layout);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [layoutErrors, setLayoutErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string>();
  const [formKey, setFormKey] = useState(0);

  // Personal channels (sign-in, matching, coverage, invites) once the channel is on.
  const showPeople = strategy.contactResolution.type === "identity" && strategy.enabled;
  const extraSections = useMemo(
    () => [
      ...(layoutSchema ? [{ id: CHANNEL_LAYOUT_SECTION, title: "Message layout" }] : []),
      ...(showPeople ? [{ id: CHANNEL_PEOPLE_SECTION, title: "How people connect" }] : []),
    ],
    [layoutSchema, showPeople],
  );
  const guide = strategy.adminInstructions?.trim() ?? "";
  const leadSections = useMemo(
    () => (guide === "" ? [] : [{ id: CHANNEL_GUIDE_SECTION, title: "Before you start" }]),
    [guide],
  );
  const setup = useConnectorSetup({
    prefix: CHANNEL_EDITOR_PREFIX,
    mode: "edit",
    schema: hasFields ? schema : undefined,
    value: config,
    stored: initial.config,
    keptSecrets,
    idPrefix: CHANNEL_FIELD_PREFIX,
    typeId: strategy.qualifiedId,
    leadSections,
    extraSections,
    hasTest: true,
    hasStatus: true,
  });

  const draft = { config, layout, enabled };
  const dirty = channelDraftDirty({ initial, draft });
  const guard = useUnsavedChangesGuard({
    dirty,
    prompt: {
      title: "Discard unsaved changes?",
      description: "You have unsaved changes to this channel. Leaving now discards them.",
      confirmLabel: "Discard changes",
    },
  });

  const onSaved = () => {
    guard.markSaved();
    void navigate(routingPath());
  };
  const onFailed = (error: unknown) => {
    const { fieldErrors: mapped, message } = channelSaveErrors({ schema, error });
    setFieldErrors(mapped);
    setFormError(message);
  };
  const updateMutation = client.updateDeliveryStrategy.useGatedMutation({
    toast: { ok: "Channel saved", fail: "Failed to save channel" },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const testMutation = client.testDeliveryStrategy.useGatedMutation();

  const save = () => {
    setFormError(undefined);
    const prepared = prepareConfigSubmit({ schema, value: config, stored: initial.config, keepExistingSecretFields: keptSecrets });
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      return;
    }
    const preparedLayout = layoutSchema
      ? prepareConfigSubmit({ schema: layoutSchema, value: layout, stored: initial.layout })
      : undefined;
    if (preparedLayout && !preparedLayout.ok) {
      setLayoutErrors(preparedLayout.errors);
      setup.editor.jumpTo(setup.editor.anchorOf(CHANNEL_LAYOUT_SECTION));
      return;
    }
    setFieldErrors({});
    setLayoutErrors({});
    updateMutation.mutate({
      strategyId: strategy.qualifiedId,
      enabled,
      ...(hasFields ? { config: prepared.config } : {}),
      ...(preparedLayout?.ok ? { layoutConfig: preparedLayout.config } : {}),
    });
  };

  const leave = async () => {
    if (await guard.confirmDiscard()) void navigate(routingPath());
  };
  const discard = () => {
    setConfig(initial.config);
    setLayout(initial.layout);
    setEnabled(initial.enabled);
    setFieldErrors({});
    setLayoutErrors({});
    setFormError(undefined);
    setFormKey((key) => key + 1);
  };

  // Test: the draft is validated, then a test message goes to the caller's own address.
  const runTest = async (): Promise<ConnectionTestResult> => {
    const planned = channelTestInput({
      strategyId: strategy.qualifiedId,
      schema,
      value: config,
      stored: initial.config,
      keptSecrets,
    });
    if (!planned.ok) {
      setFieldErrors(planned.errors);
      return { ok: false, message: "Fix the settings above before testing." };
    }
    return testMutation.mutateAsync(planned.input);
  };

  return (
    <ConnectorSetupLayout
      title={strategy.displayName}
      {...(strategy.description ? { subtitle: strategy.description } : {})}
      allowed={allowed}
      setup={setup}
      lead={
        guide === "" ? undefined : (
          <EditorSection
            {...setup.editor.sectionProps(CHANNEL_GUIDE_SECTION)}
            description="What to prepare on the service's side."
            summary="Setup guide"
          >
            <MarkdownBlock size="sm">{guide}</MarkdownBlock>
            {strategy.interactionsUrl && (
              <div className="mt-4 space-y-1">
                <p className="text-sm font-medium">Acknowledge button address</p>
                <p className="text-sm text-muted-foreground">
                  Give this address to {strategy.displayName} where the guide asks for it.
                </p>
                <CopyableValue label="Address" value={strategy.interactionsUrl} />
              </div>
            )}
          </EditorSection>
        )
      }
      form={{
        schema,
        value: config,
        onChange: setConfig,
        onDefaultsFilled: (fill) => {
          setConfig(fill);
          setInitial((previous) => ({ ...previous, config: fill(previous.config) }));
        },
        idPrefix: CHANNEL_FIELD_PREFIX,
        keptSecrets,
        errors: fieldErrors,
        resetKey: formKey,
      }}
      test={{
        onTest: runTest,
        resetKey: JSON.stringify(config),
        disabled: setup.issues.length > 0 || !testMutation.allowed,
        ...(channelTestDisabledReason({ issueCount: setup.issues.length })
          ? { disabledReason: channelTestDisabledReason({ issueCount: setup.issues.length })! }
          : {}),
        idleHint: channelTestHint({ name: strategy.displayName }),
        description: `Send yourself a test message through ${strategy.displayName} with the settings above, before or after you save.`,
      }}
      status={{
        enabled,
        onEnabledChange: setEnabled,
        label: "Enable this channel",
        description:
          "A disabled channel keeps its settings but delivers nothing. People can only connect it while it is on.",
      }}
      {...(formError ? { formError } : {})}
      saveBar={{
        dirty,
        saving: updateMutation.isPending,
        summary: [
          channelSaveSummary({
            name: strategy.displayName,
            enabled,
            wasEnabled: initial.enabled,
          }),
        ],
        onSave: save,
        onDiscard: discard,
        onCancel: () => void leave(),
      }}
    >
      {layoutSchema && (
        <EditorSection
          {...setup.editor.sectionProps(CHANNEL_LAYOUT_SECTION)}
          description="How messages from this channel look."
          summary={layoutSummary({ value: layout })}
        >
          <DynamicForm
            key={`layout-${formKey}`}
            schema={layoutSchema}
            value={layout}
            onChange={setLayout}
            onDefaultsFilled={(fill) => {
              setLayout(fill);
              setInitial((previous) => ({ ...previous, layout: fill(previous.layout) }));
            }}
            fieldErrors={layoutErrors}
            idPrefix={CHANNEL_LAYOUT_FIELD_PREFIX}
          />
        </EditorSection>
      )}
      {showPeople && (
        <EditorSection
          {...setup.editor.sectionProps(CHANNEL_PEOPLE_SECTION)}
          description="Sign-in, matching, coverage and invites for people who connect their own address."
          summary="Sign-in and matching"
        >
          <ChannelIdentityAdminPanel strategyId={strategy.qualifiedId} />
        </EditorSection>
      )}
    </ConnectorSetupLayout>
  );
};
