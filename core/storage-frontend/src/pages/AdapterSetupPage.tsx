import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { CheckCircle2, CircleExclamationPoint } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  StorageApi,
  storageRoutes,
  type AdapterInfo,
  type ProbeResult,
  type StorageSizeClass,
} from "@checkstack/storage-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  Button,
  ConnectionTestPanel,
  DynamicForm,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  type FieldErrorMap,
  FormError,
  LoadingSpinner,
  PageLayout,
  QueryErrorState,
  applySchemaDefaults,
  configSaveErrors,
  formatTestDuration,
  mergeSectionValue,
  prepareConfigSubmit,
  resolveSchemaAnchor,
  schemaSectionIssues,
  schemaSectionSummary,
  splitSchemaSections,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
  type JsonSchema,
} from "@checkstack/ui";
import {
  hasSettings,
  keptSecretKeys,
  probeStepLabel,
  probeToTestResult,
  settingsDirty,
  sizeClassLabel,
  usableClasses,
} from "../storage.logic";

const PREFIX = "sa";
const FIELD_PREFIX = "sa-field";
const TEST_SECTION = "test";
const USE_SECTION = "use";

const storageHome = () => resolveRoute(storageRoutes.routes.home);

const ProbeSteps: React.FC<{ probe: ProbeResult }> = ({ probe }) => (
  <ol className="space-y-1.5 text-sm" aria-label="Connection test steps">
    {probe.steps.map((step) => (
      <li key={step.name} className="flex flex-wrap items-start gap-2">
        {step.ok ? (
          <CheckCircle2
            className="mt-0.5 size-4 shrink-0 text-status-up-text"
            aria-hidden
          />
        ) : (
          <CircleExclamationPoint
            className="mt-0.5 size-4 shrink-0 text-status-down-text"
            aria-hidden
          />
        )}
        <span className="font-medium">
          {probeStepLabel({ name: step.name })}
        </span>
        <span className="text-muted-foreground">
          {formatTestDuration({ durationMs: step.durationMs })}
        </span>
        {step.message && (
          <span className="basis-full pl-6 text-status-down-text">
            {step.message}
          </span>
        )}
      </li>
    ))}
  </ol>
);

/**
 * Set up one storage adapter (`/settings/storage/adapter/:adapterId`): its
 * settings, a connection test of the unsaved draft, and shortcuts to use it
 * for small or large files once it is saved.
 */
export const AdapterSetup: React.FC<{ adapterId: string | undefined }> = ({
  adapterId,
}) => {
  const client = usePluginClient(StorageApi);
  const navigate = useNavigate();
  // `gcTime: 0`: the form seeds from this read once, so a cached pre-save copy
  // must never race that seed when the page is reopened.
  const overviewRead = client.getOverview.useGatedQuery({}, { gcTime: 0 });
  const overview = readyData(overviewRead);
  const adapter = overview?.adapters.find((entry) => entry.id === adapterId);
  const title = adapter ? adapter.displayName : "Adapter setup";
  const mayManage = client.saveAdapterConfig.useGatedMutation();

  if (overviewRead.state === "error") {
    return (
      <PageLayout title={title} allowed={mayManage.allowed}>
        <QueryErrorState
          error={overviewRead.error}
          resource="storage adapters"
          onRetry={() => void overviewRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (overview === undefined) {
    return (
      <PageLayout title={title} loading allowed={mayManage.allowed}>
        <LoadingSpinner />
      </PageLayout>
    );
  }
  if (!adapter) {
    return (
      <PageLayout title="Adapter not found" allowed={mayManage.allowed}>
        <div className="space-y-4 py-12 text-center">
          <p className="text-muted-foreground">
            This storage adapter is not installed on this server.
          </p>
          <Button variant="secondary" onClick={() => void navigate(storageHome())}>
            Back to the storage page
          </Button>
        </div>
      </PageLayout>
    );
  }
  return <AdapterSetupForm adapter={adapter} allowed={mayManage.allowed} />;
};

const AdapterSetupForm: React.FC<{
  adapter: AdapterInfo;
  allowed: boolean;
}> = ({ adapter, allowed }) => {
  const navigate = useNavigate();
  const client = usePluginClient(StorageApi);
  const schema = adapter.configSchema as JsonSchema;
  const withForm = hasSettings({ schema: adapter.configSchema });
  const kept = useMemo(
    () =>
      keptSecretKeys({
        schema: adapter.configSchema,
        configured: adapter.configured,
      }),
    [adapter],
  );

  const [initial, setInitial] = useState<Record<string, unknown>>(() =>
    withForm
      ? applySchemaDefaults({ schema, value: adapter.config ?? {} }).value
      : {},
  );
  const [value, setValue] = useState<Record<string, unknown>>(initial);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const [saved, setSaved] = useState(adapter.configured);
  const [probe, setProbe] = useState<{ key: string; result: ProbeResult }>();
  const [chosen, setChosen] = useState<string>();

  const formSections = useMemo(
    () => (withForm ? splitSchemaSections({ schema }) : []),
    [schema, withForm],
  );
  const sectionDefs = useMemo(
    () => [
      ...formSections.map((section) => ({
        id: section.id,
        title: section.title,
      })),
      { id: TEST_SECTION, title: "Connection test" },
      { id: USE_SECTION, title: "Use this adapter" },
    ],
    [formSections],
  );
  const issues = withForm
    ? schemaSectionIssues({
        sections: formSections,
        value,
        keptSecrets: kept,
        idPrefix: FIELD_PREFIX,
      })
    : [];
  const editor = useEditorSections<string>({
    prefix: PREFIX,
    sections: sectionDefs,
    issues,
  });
  const jumpToIssue = (anchor: string) => {
    const issue = issues.find((entry) => entry.anchor === anchor);
    if (!issue) {
      editor.jumpTo(anchor);
      return;
    }
    editor.setExpanded(issue.section, true);
    editor.jumpTo(
      resolveSchemaAnchor({
        idPrefix: FIELD_PREFIX,
        anchor,
        exists: (id) => document.querySelector(`#${CSS.escape(id)}`) !== null,
      }),
    );
  };

  const dirty = withForm && settingsDirty({ initial, value });
  const guard = useUnsavedChangesGuard({
    dirty,
    prompt: {
      title: "Discard unsaved changes?",
      description:
        "You have unsaved changes to this adapter. Leaving now discards them.",
      confirmLabel: "Discard changes",
    },
  });

  const saveMutation = client.saveAdapterConfig.useGatedMutation({
    toast: { ok: "Adapter settings saved" },
    onSuccess: () => {
      guard.markSaved();
      setInitial(value);
      setSaved(true);
    },
    onError: (error) => {
      const { fieldErrors: mapped, message } = configSaveErrors({
        schema,
        error,
        fallback: "Saving the settings failed.",
      });
      setFieldErrors(mapped);
      setFormError(message);
    },
  });
  const testMutation = client.testAdapter.useGatedMutation();
  const selectMutation = client.selectAdapter.useGatedMutation({
    toast: { ok: "Storage choice saved" },
  });

  const prepare = () =>
    withForm
      ? prepareConfigSubmit({ schema, value, keepExistingSecretFields: kept })
      : ({ ok: true, config: {} } as const);

  const save = () => {
    setFormError(undefined);
    if (issues.length > 0) {
      jumpToIssue(issues[0]!.anchor);
      return;
    }
    const prepared = prepare();
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      return;
    }
    setFieldErrors({});
    saveMutation.mutate({ adapterId: adapter.id, config: prepared.config });
  };
  useSaveShortcut({ onSave: save, enabled: allowed && withForm });

  const resetKey = JSON.stringify(value);
  const onTest = async () => {
    const prepared = prepare();
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      return {
        ok: false,
        message: "Fix the highlighted settings, then test again.",
      };
    }
    const result = await testMutation.mutateAsync({
      adapterId: adapter.id,
      ...(withForm ? { config: prepared.config } : {}),
    });
    setProbe({ key: resetKey, result });
    return probeToTestResult({ result });
  };

  const leave = async () => {
    if (await guard.confirmDiscard()) void navigate(storageHome());
  };
  const discard = () => {
    setValue(initial);
    setFieldErrors({});
    setFormError(undefined);
    setFormKey((key) => key + 1);
  };

  const chooseFor = async ({ sizeClass }: { sizeClass: StorageSizeClass }) => {
    await selectMutation.mutateAsync({ sizeClass, adapterId: adapter.id });
    setChosen(sizeClass);
  };
  const classes = usableClasses({ adapter });
  const shownProbe = probe?.key === resetKey ? probe.result : undefined;

  return (
    <PageLayout
      title={adapter.displayName}
      subtitle={adapter.description}
      maxWidth="full"
      allowed={allowed}
    >
      <EditorBody index={editor.indexProps}>
        {withForm ? (
          formSections.map((section) => (
            <EditorSection
              key={section.id}
              {...editor.sectionProps(section.id)}
              {...(section.description
                ? { description: section.description }
                : {})}
              summary={schemaSectionSummary({
                section,
                value,
                keptSecrets: kept,
              })}
            >
              <DynamicForm
                key={`${section.id}-${formKey}`}
                schema={section.schema}
                value={value}
                onChange={(next) =>
                  setValue((previous) =>
                    mergeSectionValue({ previous, next, keys: section.keys }),
                  )
                }
                showInlineErrors
                fieldErrors={fieldErrors}
                keepExistingSecretFields={kept}
                idPrefix={FIELD_PREFIX}
              />
            </EditorSection>
          ))
        ) : (
          <Alert variant="info">
            <AlertContent>
              <AlertTitle>Nothing to set up</AlertTitle>
              <AlertDescription>
                {adapter.displayName} needs no settings. It holds small files
                only, with a hard cap per file, in the database Checkstack
                already uses.
              </AlertDescription>
            </AlertContent>
          </Alert>
        )}

        <EditorSection
          {...editor.sectionProps(TEST_SECTION)}
          description="Writes a small probe file, reads it back, compares the bytes and deletes it, using the settings above even before you save them."
          summary={shownProbe ? shownProbe.message : "Not run yet"}
        >
          <ConnectionTestPanel
            onTest={onTest}
            resetKey={resetKey}
            disabled={!allowed}
            idleHint="Check that Checkstack can store and read files with these settings."
          />
          {shownProbe && <ProbeSteps probe={shownProbe} />}
        </EditorSection>

        <EditorSection
          {...editor.sectionProps(USE_SECTION)}
          description="Choose which files this adapter stores. Files already stored elsewhere stay readable; move them from the Storage page."
          summary={
            chosen
              ? `In use for ${chosen} files`
              : saved
                ? "Saved"
                : "Save the settings first"
          }
        >
          <div className="flex flex-wrap gap-2">
            {classes.map((sizeClass) => (
              <Button
                key={sizeClass}
                variant="secondary"
                disabled={
                  !allowed || !saved || dirty || selectMutation.isPending
                }
                onClick={() => void chooseFor({ sizeClass })}
              >
                Use for {sizeClassLabel({ sizeClass }).toLowerCase()}
              </Button>
            ))}
          </div>
          {!saved && (
            <p className="text-sm text-muted-foreground">
              Save the settings before you use this adapter.
            </p>
          )}
          {saved && dirty && (
            <p className="text-sm text-muted-foreground">
              Save your changes before you use this adapter.
            </p>
          )}
          {adapter.sizeClasses.length === 1 && (
            <p className="text-sm text-muted-foreground">
              {adapter.displayName} holds small files only. Large files need
              S3-compatible storage or a local folder.
            </p>
          )}
        </EditorSection>

        <FormError>{formError}</FormError>

        <EditorSaveBar
          mode="edit"
          summary={[
            withForm
              ? `Saves the settings of ${adapter.displayName}. Every instance uses them at once.`
              : `${adapter.displayName} has no settings to save.`,
          ]}
          issues={issues}
          dirty={dirty}
          saving={saveMutation.isPending}
          onSave={save}
          onDiscard={discard}
          onCancel={() => void leave()}
          onJump={jumpToIssue}
          {...(withForm
            ? {}
            : { readOnlyReason: `${adapter.displayName} needs no settings.` })}
        />
      </EditorBody>
    </PageLayout>
  );
};

/** The route page: reads `:adapterId` from the URL. */
export const AdapterSetupPage: React.FC = () => {
  const { adapterId } = useParams<{ adapterId: string }>();
  return <AdapterSetup adapterId={adapterId} />;
};
