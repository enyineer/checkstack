import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { CheckCircle2, CircleExclamationPoint } from "lucide-react";
import { resolveRoute, CHANGES_SAVED, countLabel } from "@checkstack/common";
import { readyData, useBreadcrumbLabel, usePluginClient } from "@checkstack/frontend-api";
import {
  StorageApi,
  storageRoutes,
  type AdapterInfo,
  type ProbeResult,
  type StorageSizeClass,
} from "@checkstack/storage-common";
import {
  NotFound,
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
  PageLayout,
  QueryErrorState,
  applySchemaDefaults,
  configSaveErrors,
  testDurationNote,
  mergeSectionValue,
  prepareConfigSubmit,
  schemaSectionIssues,
  schemaSectionSummary,
  splitSchemaSections,
  useConfirm,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
  type JsonSchema,
} from "@checkstack/ui";
import { useSecretNames } from "@checkstack/secrets-frontend";
import {
  hasSettings,
  keptSecretKeys,
  probeStepLabel,
  probeToTestResult,
  settingsDirty,
  sizeClassLabel,
  usableClasses,
  filesStoredOn,
  movesStoredFiles,
  NEW_FILES_ONLY,
} from "../storage.logic";
import { useChooseStorage, type FailedChoice } from "../useChooseStorage";
import { FailedChoiceAlert } from "../components/FailedChoiceAlert";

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
          {testDurationNote({ durationMs: step.durationMs })}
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
 * Set up one storage option (`/settings/storage/adapter/:adapterId`): its
 * settings, a connection test of the unsaved draft, and shortcuts to use it
 * for small or large files once it is saved.
 */
export const AdapterSetup: React.FC<{ adapterId: string | undefined }> = ({
  adapterId,
}) => {
  const client = usePluginClient(StorageApi);
  // `gcTime: 0`: the form seeds from this read once, so a cached pre-save copy
  // must never race that seed when the page is reopened.
  const overviewRead = client.getOverview.useGatedQuery({}, { gcTime: 0, keepOnError: true });
  const overview = readyData(overviewRead);
  const adapter = overview?.adapters.find((entry) => entry.id === adapterId);
  const title = adapter ? adapter.displayName : "Storage option";
  useBreadcrumbLabel({
    routeId: storageRoutes.routes.adapter.id,
    label: adapter?.displayName,
  });
  const mayManage = client.saveAdapterConfig.useGatedMutation();

  if (overviewRead.state === "error") {
    return (
      <PageLayout maxWidth="full" title={title} allowed={mayManage.allowed} loading={mayManage.accessLoading}>
        <QueryErrorState
          error={overviewRead.error}
          resource="storage option"
          onRetry={() => void overviewRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (overview === undefined) {
    return (
      <PageLayout maxWidth="full" title={title} loading loadingKind="form" allowed={mayManage.allowed}>
        {null}
      </PageLayout>
    );
  }
  if (!adapter) {
    return (
      <NotFound
        subject="storage option"
        backTo={{ label: "storage", to: storageHome() }}
      />
    );
  }
  return (
    <AdapterSetupForm
      adapter={adapter}
      inUseFor={overview.classes
        .filter(({ adapterId: used }) => used === adapter.id)
        .map(({ sizeClass }) => sizeClass)}
      storedFiles={filesStoredOn({ overview, adapterId: adapter.id })}
      allowed={mayManage.allowed}
    />
  );
};

const AdapterSetupForm: React.FC<{
  adapter: AdapterInfo;
  /** The sizes of files this option stores now. */
  inUseFor: readonly StorageSizeClass[];
  /** How many files are stored with the saved settings. */
  storedFiles: number;
  allowed: boolean;
}> = ({ adapter, inUseFor, storedFiles, allowed }) => {
  const navigate = useNavigate();
  const client = usePluginClient(StorageApi);
  const { secretNames } = useSecretNames();
  const schema = adapter.configSchema as JsonSchema;
  const withForm = hasSettings({ schema: adapter.configSchema });
  const kept = useMemo(
    () =>
      keptSecretKeys({ storedSecretFields: adapter.storedSecretFields }),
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
      { id: USE_SECTION, title: "Use it" },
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

  const dirty = withForm && settingsDirty({ initial, value });
  const guard = useUnsavedChangesGuard({ dirty });
  const confirm = useConfirm();

  const saveMutation = client.saveAdapterConfig.useGatedMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: () => {
      guard.markSaved();
      setInitial(value);
      setSaved(true);
    },
    onError: (error) => {
      const { fieldErrors: mapped, message } = configSaveErrors({
        schema,
        error,
        fallback: "Your changes were not saved. Try again.",
      });
      setFieldErrors(mapped);
      setFormError(message);
    },
  });
  const testMutation = client.testAdapter.useGatedMutation();
  const choice = useChooseStorage();
  const [failedChoice, setFailedChoice] = useState<FailedChoice>();

  const prepare = () =>
    withForm
      ? prepareConfigSubmit({ schema, value, keepExistingSecretFields: kept })
      : ({ ok: true, config: {} } as const);

  const save = async () => {
    setFormError(undefined);
    if (issues.length > 0) {
      editor.jumpTo(issues[0]!.anchor);
      return;
    }
    const prepared = prepare();
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      return;
    }
    setFieldErrors({});
    if (movesStoredFiles({ schema: adapter.configSchema, initial, value, storedFiles })) {
      const confirmed = await confirm.confirmAction({
        action: "saveChanges",
        name: adapter.displayName,
        effect: `${countLabel({ count: storedFiles, singular: "file" })} ${storedFiles === 1 ? "is" : "are"} stored with the current settings, and Checkstack only finds ${storedFiles === 1 ? "it" : "them"} again if the new settings lead to the same files. If you change the place, copy the files there first.`,
      });
      if (!confirmed) return;
    }
    saveMutation.mutate({ adapterId: adapter.id, config: prepared.config });
  };
  useSaveShortcut({ onSave: () => void save(), pending: saveMutation.isPending, enabled: allowed && withForm });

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
    let result: ProbeResult;
    try {
      result = await testMutation.mutateAsync({
        adapterId: adapter.id,
        ...(withForm ? { config: prepared.config } : {}),
      });
    } catch (error) {
      // Such as a saved key that has to be entered again for a new address.
      const { fieldErrors: mapped, message } = configSaveErrors({
        schema,
        error,
        fallback: "The test could not run. Try again.",
      });
      setFieldErrors(mapped);
      return {
        ok: false,
        message: message ?? "Fix the highlighted settings, then test again.",
      };
    }
    setFieldErrors({});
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
    setFailedChoice(undefined);
    setFailedChoice(await choice.choose({ sizeClass, adapter }));
  };
  const classes = usableClasses({ adapter });
  const shownProbe = probe?.key === resetKey ? probe.result : undefined;

  return (
    <PageLayout
      title={adapter.displayName}
      subtitle={adapter.description}
      maxWidth="full"
      allowed={allowed}
      loading={false}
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
                onValueChange={(next) =>
                  setValue((previous) =>
                    mergeSectionValue({ previous, next, keys: section.keys }),
                  )
                }
                onDefaultsFilled={(fill) => {
                  setValue(fill);
                  setInitial(fill);
                }}
                fieldErrors={fieldErrors}
                keepExistingSecretFields={kept}
                secretNames={secretNames}
                idPrefix={FIELD_PREFIX}
              />
            </EditorSection>
          ))
        ) : (
          <Alert tone="info">
            <AlertContent>
              <AlertTitle>Nothing to set up</AlertTitle>
              <AlertDescription>
                {adapter.displayName} needs no settings: it uses the database
                that Checkstack already runs on.
              </AlertDescription>
            </AlertContent>
          </Alert>
        )}

        <EditorSection
          {...editor.sectionProps(TEST_SECTION)}
          description="Writes a small file, reads it back, compares it and deletes it. It uses the settings above, even before you save them."
          summary={shownProbe ? shownProbe.message : "Not tested yet"}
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
          description={NEW_FILES_ONLY}
          summary={
            inUseFor.length > 0
              ? `In use for ${inUseFor.join(" and ")} files`
              : saved
                ? "Saved"
                : "Save the settings first"
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            {classes.map((sizeClass) => inUseFor.includes(sizeClass) ? (
              <span
                key={sizeClass}
                className="inline-flex items-center gap-1.5 text-sm font-medium"
              >
                <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
                In use for {sizeClassLabel({ sizeClass }).toLowerCase()}
              </span>
            ) : (
              <Button
                key={sizeClass}
                variant="secondary"
                disabled={
                  !allowed || !saved || dirty || choice.pending
                }
                onClick={() => void chooseFor({ sizeClass })}
              >
                Use for {sizeClassLabel({ sizeClass }).toLowerCase()}
              </Button>
            ))}
          </div>
          {choice.testing && (
            <p className="text-sm text-muted-foreground" role="status">
              Testing it first...
            </p>
          )}
          {failedChoice && <FailedChoiceAlert failed={failedChoice} />}
          {!saved && (
            <p className="text-sm text-muted-foreground">
              Save the settings before you use it.
            </p>
          )}
          {saved && dirty && (
            <p className="text-sm text-muted-foreground">
              Save your changes before you use it.
            </p>
          )}
          {adapter.sizeClasses.length === 1 && (
            <p className="text-sm text-muted-foreground">
              {adapter.displayName} stores small files only.
            </p>
          )}
        </EditorSection>

        <FormError>{formError}</FormError>

        <EditorSaveBar
          mode="edit"
          summary={[
            withForm
              ? `Saves the settings of ${adapter.displayName}. Every server uses them at once.`
              : `${adapter.displayName} has no settings to save.`,
          ]}
          issues={issues}
          dirty={dirty}
          pending={saveMutation.isPending}
          onSave={() => void save()}
          onDiscard={discard}
          onCancel={() => void leave()}
          onJump={editor.jumpTo}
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
