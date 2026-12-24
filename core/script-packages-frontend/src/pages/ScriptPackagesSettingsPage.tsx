import React from "react";
import { Download, RefreshCw } from "lucide-react";
import {
  usePluginClient,
  accessApiRef,
  readyData,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { useSignal } from "@checkstack/signal-frontend";
import {
  ScriptPackagesApi,
  PackageVersionSchema,
  SCRIPT_PACKAGES_AUDIT_COMPLETED_SIGNAL,
  auditSeverityToKind,
} from "@checkstack/script-packages-common";
import { PackageNameCombobox } from "../components/PackageNameCombobox";
import { PackageVersionCombobox } from "../components/PackageVersionCombobox";
import {
  applyLatestDistTag,
  versionFromHit,
} from "../components/version-autofill";
import { SummaryPanel } from "../components/SummaryPanel";
import { PackageStorageSummary } from "../components/PackageStorageSummary";
import { AllowedPackagesTable } from "../components/AllowedPackagesTable";
import { AuditAdvisoriesTable } from "../components/AuditAdvisoriesTable";
import { SatelliteSyncTable } from "../components/SatelliteSyncTable";
import {
  SettingsPageLayout,
  SettingsSection,
  StatusBadge,
  Button,
  Input,
  NumberInput,
  Label,
  Badge,
  SettingsSaveBar,
  Toggle,
  Alert,
  AlertTitle,
  AlertDescription,
  LoadingSpinner,
  QueryBoundary,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  useEditorForm,
  formatBytes,
  formatDateTime,
  FormGrid,
  FormRow,
  FormError,
  Spinner,
  NO_VALUE,
} from "@checkstack/ui";
import { extractErrorMessage, loadErrorText } from "@checkstack/common";
import {
  auditPostureKind,
  installStatusKind,
  installStatusWord,
} from "./status-display";

/** MB (UI unit) → bytes (the size-cap schema unit). */
function mbToBytes(value: number): number {
  return Math.round(value * 1024 * 1024);
}

const SettingsContent: React.FC = () => {
  const client = usePluginClient(ScriptPackagesApi);
  const accessApi = useApi(accessApiRef);
  // The page is readable with the read rule (derived from the list procedure);
  // every control that changes something is gated by its own mutation below.
  const { allowed, loading: accessLoading } = accessApi.useProcedureAccess(
    ScriptPackagesApi.contract.listPackages,
  );

  const packagesQuery = client.listPackages.useGatedQuery();
  const installStateQuery = client.getInstallState.useGatedQuery({});
  // gcTime: 0 on the loader queries that seed editable form state via
  // useInitOnceForKey — otherwise stale-while-revalidate can race the
  // one-shot init and reopened editors would show pre-mutation values.
  const registryQuery = client.getRegistryConfig.useGatedQuery(undefined, {
    gcTime: 0,
  });
  const sizeCapQuery = client.getSizeCapConfig.useGatedQuery(undefined, {
    gcTime: 0,
  });
  const satellitesQuery = client.listSatelliteSyncState.useGatedQuery();
  const auditQuery = client.getAuditState.useGatedQuery();

  // Live-refresh the audit findings when a scheduled or on-demand pass
  // completes (the runner broadcasts on completion).
  useSignal(SCRIPT_PACKAGES_AUDIT_COMPLETED_SIGNAL, () => {
    void auditQuery.refetch();
  });

  const addMutation = client.addPackage.useGatedMutation();
  const removeMutation = client.removePackage.useGatedMutation();
  const setEnabledMutation = client.setPackageEnabled.useGatedMutation();
  const installMutation = client.installNow.useGatedMutation();
  const setRegistryMutation = client.setRegistryConfig.useGatedMutation();
  const setSizeCapMutation = client.setSizeCapConfig.useGatedMutation();
  const auditMutation = client.auditNow.useGatedMutation();

  const [name, setName] = React.useState("");
  const [version, setVersion] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  // Editable Advanced-config state, seeded once from the loader queries.

  // Seed editable state once per persisted version. Using `updatedAt` as the
  // key re-seeds the form after a successful save (the mutation invalidates
  // the query → a fresh `updatedAt`) without clobbering in-progress edits on
  // unrelated background refetches.
  // One editor per section, each seeded from its own loader query.
  // The forms prefill from the loaded config (a neutral fallback); a failed
  // read is named in the alert at the top of the page.
  const registryConfig = readyData(registryQuery);
  const registryEditor = useEditorForm({
    data: registryConfig,
    key: (cfg) => cfg.updatedAt?.toISOString() ?? "registry",
    // Write-only: blank = leave the stored token untouched. The schema returns
    // only `hasAuthToken`, never the value, so the input always starts empty.
    toForm: (cfg) => ({
      registryUrl: cfg.registryUrl,
      ignoreScripts: cfg.ignoreScripts,
      authTokenInput: "",
    }),
    initial: { registryUrl: "", ignoreScripts: true, authTokenInput: "" },
    onSubmitError: (error_) => setError(extractErrorMessage(error_)),
  });
  const { registryUrl, ignoreScripts, authTokenInput } = registryEditor.form;
  const setRegistryUrl = (value: string) =>
    registryEditor.patch({ registryUrl: value });
  const setIgnoreScripts = (value: boolean) =>
    registryEditor.patch({ ignoreScripts: value });
  const setAuthTokenInput = (value: string) =>
    registryEditor.patch({ authTokenInput: value });

  const sizeCapEditor = useEditorForm({
    data: readyData(sizeCapQuery),
    key: () => "size-cap",
    toForm: (cfg): { warnMb: number | null; blockMb: number | null } => ({
      warnMb: cfg.warnBytes / (1024 * 1024),
      blockMb: cfg.blockBytes / (1024 * 1024),
    }),
    initial: { warnMb: null, blockMb: null },
    onSubmitError: (error_) => setError(extractErrorMessage(error_)),
  });
  const { warnMb, blockMb } = sizeCapEditor.form;
  const setWarnMb = (value: number | null) => sizeCapEditor.patch({ warnMb: value });
  const setBlockMb = (value: number | null) => sizeCapEditor.patch({ blockMb: value });

  if (accessLoading) return <LoadingSpinner />;
  if (!allowed) {
    return (
      <SettingsPageLayout title="Script packages" allowed={false} loading={false}>
        {null}
      </SettingsPageLayout>
    );
  }

  const installState = readyData(installStateQuery);
  const sizeCap = readyData(sizeCapQuery);
  const satellites = readyData(satellitesQuery)?.items ?? [];
  // Reads that only fill in values: a failed one is named in one alert (with
  // a retry) instead of showing as "unknown", "never" or an empty list.
  const failedReads = [
    { label: "install state", read: installStateQuery },
    { label: "registry", read: registryQuery },
    { label: "size limits", read: sizeCapQuery },
    { label: "satellite sync", read: satellitesQuery },
  ].filter(({ read }) => read.state === "error");

  // Inline pinned-version validation: mirror the backend `addPackage`
  // (PackageVersionSchema) so an invalid free-typed version is surfaced
  // before submit rather than only as a server error. Empty → no message
  // (the Add button is already disabled), non-empty-invalid → the rule text.
  const trimmedVersion = version.trim();
  const versionParse =
    trimmedVersion.length > 0
      ? PackageVersionSchema.safeParse(trimmedVersion)
      : undefined;
  const versionError =
    versionParse && !versionParse.success
      ? (versionParse.error.issues[0]?.message ?? "Invalid version")
      : null;

  const handleAdd = async () => {
    setError(null);
    try {
      await addMutation.mutateAsync({ name: name.trim(), version: trimmedVersion });
      setName("");
      setVersion("");
    } catch (error_) {
      setError(extractErrorMessage(error_));
    }
  };

  const handleInstall = async () => {
    setError(null);
    try {
      const res = await installMutation.mutateAsync({});
      if (!res.started && res.reason) setError(res.reason);
    } catch (error_) {
      setError(extractErrorMessage(error_));
    }
  };

  const handleAudit = async () => {
    setError(null);
    try {
      const res = await auditMutation.mutateAsync({});
      if (!res.ran && res.reason) setError(res.reason);
    } catch (error_) {
      setError(extractErrorMessage(error_));
    }
  };

  const handleSaveRegistry = async () => {
    setError(null);
    const saved = await registryEditor.submit((form) =>
      setRegistryMutation.mutateAsync({
        registryUrl: form.registryUrl.trim(),
        // Scoped registries are not editable in this UI yet; preserve them.
        scopedRegistries: registryConfig?.scopedRegistries ?? [],
        ignoreScripts: form.ignoreScripts,
        // Write-only: only send when the admin typed something. A blank field
        // leaves the stored token untouched.
        ...(form.authTokenInput.length > 0
          ? { authToken: form.authTokenInput }
          : {}),
      }),
    );
    // The token is write-only: once stored it leaves the field.
    if (saved) {
      registryEditor.fillDefaults((form) => ({ ...form, authTokenInput: "" }));
    }
  };

  const handleClearAuthToken = async () => {
    setError(null);
    await registryEditor.submit(async (form) => {
      // Empty string clears the stored token (per the backend handler).
      await setRegistryMutation.mutateAsync({
        registryUrl: form.registryUrl.trim(),
        scopedRegistries: registryConfig?.scopedRegistries ?? [],
        ignoreScripts: form.ignoreScripts,
        authToken: "",
      });
    });
    registryEditor.fillDefaults((form) => ({ ...form, authTokenInput: "" }));
  };

  const handleSaveSizeCap = async () => {
    setError(null);
    await sizeCapEditor.submit(async ({ warnMb: warn, blockMb: block }) => {
      if (warn === null || block === null || warn <= 0 || block <= 0) {
        throw new Error("Size thresholds must be positive numbers (MB).");
      }
      await setSizeCapMutation.mutateAsync({
        warnBytes: mbToBytes(warn),
        blockBytes: mbToBytes(block),
      });
    });
  };

  const overWarn =
    installState && sizeCap
      ? installState.totalSizeBytes > sizeCap.warnBytes
      : false;

  const audit = readyData(auditQuery);
  const auditAdvisories = audit?.advisories ?? [];
  const auditState = audit?.state;
  const auditStatus = auditPostureKind({
    total: auditAdvisories.length,
    counts: auditState?.counts,
  });

  return (
    <SettingsPageLayout title="Script packages">
      <div className="space-y-6">
      {error && (
        <Alert tone="danger">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {failedReads.length > 0 && (
        <Alert tone="danger">
          <AlertTitle>{loadErrorText({ thing: "some settings" })}</AlertTitle>
          <AlertDescription>
            Not loaded: {failedReads.map(({ label }) => label).join(", ")}.
            Values shown for them are not current.{" "}
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto px-0"
              onClick={() => {
                for (const { read } of failedReads) void read.refetch();
              }}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Install state */}
      <SummaryPanel
        id="install"
        status={overWarn ? "degraded" : "neutral"}
        title="Install state"
        label="Installed size"
        hero={
          installState?.totalSizeBytes === undefined
            ? NO_VALUE
            : formatBytes(installState.totalSizeBytes)
        }
        trailing={
          <>
            <StatusBadge
              size="sm"
              status={installStatusKind(installState?.status)}
              label={installStatusWord(installState?.status)}
            />
            {installMutation.allowed && (
              <Button
                type="button"
                size="sm"
                onClick={handleInstall}
                disabled={
                  installMutation.isPending ||
                  installState?.status === "installing"
                }
              >
                <Download className="h-4 w-4" />
                {installState?.status === "installing"
                  ? "Installing…"
                  : "Install now"}
              </Button>
            )}
          </>
        }
      >
        {(installState?.errorMessage || (overWarn && sizeCap)) && (
          <div className="space-y-1">
            {installState?.errorMessage && (
              <FormError className="text-xs">{installState.errorMessage}</FormError>
            )}
            {overWarn && sizeCap && (
              <p className="text-xs text-muted-foreground">
                The installed packages are larger than the {formatBytes(sizeCap.warnBytes)}{" "}
                warning size.
              </p>
            )}
          </div>
        )}
      </SummaryPanel>

      {/* Vulnerability audit */}
      <SummaryPanel
        id="audit"
        status={audit ? auditStatus : "neutral"}
        title="Vulnerability audit"
        label="Open security problems"
        hero={audit ? String(auditAdvisories.length) : NO_VALUE}
        note={
          auditQuery.state === "error"
            ? "Not checked yet"
            : audit
              ? undefined
              : "Loading"
        }
        trailing={
          auditMutation.allowed ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleAudit}
              disabled={auditMutation.isPending}
            >
              {auditMutation.isPending ? (
                <Spinner icon={RefreshCw} />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {auditMutation.isPending ? "Auditing…" : "Audit now"}
            </Button>
          ) : undefined
        }
        meta={
          <>
            <span className="text-xs text-muted-foreground">Last run:</span>
            <Badge variant="secondary">
              {auditState?.lastRunAt
                ? formatDateTime(auditState.lastRunAt)
                : "never"}
            </Badge>
            {auditState && auditState.total > 0 && (
              <>
                {auditState.counts.critical > 0 && (
                  <StatusBadge
                    size="sm"
                    status={auditSeverityToKind({ severity: "critical" })}
                    label={`${auditState.counts.critical} critical`}
                  />
                )}
                {auditState.counts.high > 0 && (
                  <StatusBadge
                    size="sm"
                    status={auditSeverityToKind({ severity: "high" })}
                    label={`${auditState.counts.high} high`}
                  />
                )}
                {auditState.counts.moderate > 0 && (
                  <StatusBadge
                    size="sm"
                    status={auditSeverityToKind({ severity: "moderate" })}
                    label={`${auditState.counts.moderate} moderate`}
                  />
                )}
                {auditState.counts.low > 0 && (
                  <Badge variant="secondary">{auditState.counts.low} low</Badge>
                )}
              </>
            )}
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted-foreground">
            Checks the installed packages for known security problems once a
            day and notifies managers when a new one appears. Findings
            below cover every severity.
          </p>
          {auditState?.errorMessage && (
            <FormError className="text-xs">
              The last check failed: {auditState.errorMessage}
            </FormError>
          )}
          <QueryBoundary
            query={auditQuery}
            resource="audit findings"
            loading={<LoadingSpinner />}
          >
            {(data) => <AuditAdvisoriesTable advisories={data.advisories} />}
          </QueryBoundary>
        </div>
      </SummaryPanel>

      {/* Allowlist */}
      <SettingsSection
        id="packages"
        title="Allowed packages"
        description="The packages scripts may import, each at one fixed version. Turn a package off to keep it listed without installing it."
      >
        <div className="space-y-4">
          {addMutation.allowed && (
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Label htmlFor="pkg-name">Package</Label>
              <PackageNameCombobox
                id="pkg-name"
                value={name}
                onValueChange={(next) => {
                  // Manual typing only (selecting a suggestion routes through
                  // onSelect instead). A manual name edit invalidates the
                  // previously chosen version - it belonged to the old package.
                  setName(next);
                  setVersion("");
                }}
                onSelect={(hit) => {
                  // Picking a suggestion fills the name AND seeds the version
                  // from the hit (typically the latest published version);
                  // `onVersionsLoaded` below upgrades it to the `latest`
                  // dist-tag once the full version list resolves.
                  setName(hit.name);
                  setVersion(versionFromHit(hit));
                }}
                placeholder="e.g. lodash"
              />
            </div>
            <div className="w-40">
              <Label htmlFor="pkg-version">Version</Label>
              <PackageVersionCombobox
                id="pkg-version"
                packageName={name.trim()}
                value={version}
                onValueChange={setVersion}
                onVersionsLoaded={({ latest }) => {
                  // Default-select the registry's `latest` only when the field
                  // is still empty, so we never clobber a manual pin or a
                  // version already seeded from the search hit. Functional
                  // update so we read the freshest value, not a stale closure.
                  setVersion((cur) => applyLatestDistTag({ current: cur, latest }));
                }}
                placeholder="4.17.21"
              />
            </div>
            <Button
              type="button"
              onClick={handleAdd}
              disabled={
                !name.trim() ||
                !trimmedVersion ||
                versionError !== null ||
                addMutation.isPending
              }
            >
              Add
            </Button>
          </div>
          )}
          {addMutation.allowed && versionError && (
            <FormError className="text-xs">{versionError}</FormError>
          )}

          <QueryBoundary
            query={packagesQuery}
            resource="packages"
            loading={<LoadingSpinner />}
          >
            {(data) => (
              <AllowedPackagesTable
                packages={data.items}
                canToggle={setEnabledMutation.allowed}
                canRemove={removeMutation.allowed}
                onToggle={(change) => setEnabledMutation.mutate(change)}
                onRemove={(packageName) =>
                  removeMutation.mutate({ name: packageName })
                }
              />
            )}
          </QueryBoundary>
        </div>
      </SettingsSection>

      {/* Advanced configuration — collapsed by default so the common case
          (install state + allowlist above) stays the focus. Package archives
          live in the Storage platform; the storage section only summarizes
          it and links to Settings > Storage, where adapters are managed. */}
      <SettingsSection
        id="advanced"
        title="Advanced"
        description="Registry, where archives are stored, size caps and satellite sync."
      >
        <div>
          <Accordion mode="multiple" className="w-full">
            <AccordionItem value="registry" className="border-b">
              <AccordionTrigger className="text-sm hover:no-underline">
                Registry &amp; storage
              </AccordionTrigger>
              <AccordionContent className="space-y-4 text-sm">
                <div>
                  <Label htmlFor="registry-url">Registry URL</Label>
                  <Input
                    id="registry-url"
                    value={registryUrl}
                    onChange={(e) => setRegistryUrl(e.target.value)}
                    disabled={!setRegistryMutation.allowed}
                    placeholder="https://registry.npmjs.org/"
                    className="font-mono"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Toggle
                    checked={ignoreScripts}
                    onCheckedChange={setIgnoreScripts}
                    disabled={!setRegistryMutation.allowed}
                    ariaLabel="Ignore install scripts"
                  />
                  <span className="text-muted-foreground">
                    Ignore install scripts
                  </span>
                </div>
                {setRegistryMutation.allowed && (
                <div>
                  <Label htmlFor="registry-token">Auth token</Label>
                  <Input
                    id="registry-token"
                    type="password"
                    value={authTokenInput}
                    onChange={(e) => setAuthTokenInput(e.target.value)}
                    placeholder={
                      registryConfig?.hasAuthToken
                        ? "Configured. Type to replace, or leave blank to keep."
                        : "None. Enter a token to configure."
                    }
                  />
                </div>
                )}
                {setRegistryMutation.allowed && (
                  <SettingsSaveBar
                    dirty={registryEditor.dirty}
                    pending={setRegistryMutation.isPending}
                    onSave={handleSaveRegistry}
                    onDiscard={registryEditor.reset}
                    blockedReason={
                      registryUrl.trim() ? undefined : "Enter the registry URL"
                    }
                  >
                    {registryConfig?.hasAuthToken && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={handleClearAuthToken}
                        disabled={setRegistryMutation.isPending}
                      >
                        Clear token
                      </Button>
                    )}
                  </SettingsSaveBar>
                )}
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="storage" className="border-b">
              <AccordionTrigger className="text-sm hover:no-underline">
                Where archives are stored
              </AccordionTrigger>
              <AccordionContent className="space-y-3 text-sm">
                <PackageStorageSummary />
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="size-cap" className="border-b">
              <AccordionTrigger className="text-sm hover:no-underline">
                Size guardrail
              </AccordionTrigger>
              <AccordionContent className="space-y-3 text-sm">
                <p className="text-xs text-muted-foreground">
                  Installs warn above the warning threshold and are blocked
                  above the block threshold (resolved total size).
                </p>
                <FormGrid columns={3}>
                  <FormRow label="Warn at" htmlFor="warn-mb" className="w-40">
                    <NumberInput
                      id="warn-mb"
                      value={warnMb}
                      onValueChange={setWarnMb}
                      optional
                      min={1}
                      unit="MB"
                      disabled={!setSizeCapMutation.allowed}
                      placeholder="150"
                    />
                  </FormRow>
                  <FormRow label="Block at" htmlFor="block-mb" className="w-40">
                    <NumberInput
                      id="block-mb"
                      value={blockMb}
                      onValueChange={setBlockMb}
                      optional
                      min={1}
                      unit="MB"
                      disabled={!setSizeCapMutation.allowed}
                      placeholder="300"
                    />
                  </FormRow>

                </FormGrid>
                {setSizeCapMutation.allowed && (
                  <SettingsSaveBar
                    dirty={sizeCapEditor.dirty}
                    pending={setSizeCapMutation.isPending}
                    onSave={handleSaveSizeCap}
                    onDiscard={sizeCapEditor.reset}
                    blockedReason={
                      warnMb === null || blockMb === null
                        ? "Enter both thresholds"
                        : undefined
                    }
                  />
                )}
              </AccordionContent>
            </AccordionItem>

            {satellites.length > 0 && (
              <AccordionItem value="satellites" className="border-b-0">
                <AccordionTrigger className="text-sm hover:no-underline">
                  Satellite sync
                </AccordionTrigger>
                <AccordionContent>
                  <SatelliteSyncTable rows={satellites} />
                </AccordionContent>
              </AccordionItem>
            )}
          </Accordion>
        </div>
      </SettingsSection>
      </div>
    </SettingsPageLayout>
  );
};

/**
 * Admin Settings -> Script Packages page. Curates the pinned allowlist,
 * shows install state + size, summarizes registry / storage config, and
 * surfaces per-satellite sync status. Readable with `script-packages.read`;
 * every control that changes something is gated on its own procedure
 * (`script-packages.manage`).
 */
export const ScriptPackagesSettingsPage = wrapInSuspense(SettingsContent);
