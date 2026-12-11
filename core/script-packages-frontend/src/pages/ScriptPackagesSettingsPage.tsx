import React from "react";
import {
  Package,
  Trash2,
  Download,
  RefreshCw,
  Recycle,
} from "lucide-react";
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
import { SurfaceList, SurfaceListRow } from "../components/SurfaceList";
import {
  SettingsPageLayout,
  SettingsSection,
  StatusBadge,
  Button,
  Input,
  NumberInput,
  Label,
  Badge,
  Toggle,
  Alert,
  AlertTitle,
  AlertDescription,
  AccessDenied,
  LoadingSpinner,
  QueryBoundary,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  useConfirm,
  usePerformance,
  useEditorForm,
  cn,
  formatBytes,
  formatDateTime,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import {
  auditPostureKind,
  installStatusKind,
  satelliteSyncKind,
} from "./status-display";

/**
 * Advisory URLs come from an external registry response; only render them as
 * links when they are plain http(s) so a hostile `javascript:` value is inert.
 */
function isHttpUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  try {
    const { protocol } = new URL(raw);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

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
  const storageQuery = client.getStorageConfig.useGatedQuery(undefined, {
    gcTime: 0,
    // Poll while a migration is running so progress + completion show live.
    refetchInterval: (query) =>
      query.state.data?.migrationStatus === "migrating" ? 1500 : false,
  });
  const backendsQuery = client.listStorageBackends.useGatedQuery();
  const satellitesQuery = client.listSatelliteSyncState.useGatedQuery();
  const blobGcQuery = client.getBlobGcState.useGatedQuery();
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
  const migrateMutation = client.migrateStorage.useGatedMutation();
  const gcMutation = client.gcBlobs.useGatedMutation();
  const setRegistryMutation = client.setRegistryConfig.useGatedMutation();
  const setSizeCapMutation = client.setSizeCapConfig.useGatedMutation();
  const setStorageBackendMutation = client.setStorageBackend.useGatedMutation();
  const auditMutation = client.auditNow.useGatedMutation();

  const { isLowPower } = usePerformance();
  const [name, setName] = React.useState("");
  const [version, setVersion] = React.useState("");
  const [migrateTarget, setMigrateTarget] = React.useState<string>("");
  const confirm = useConfirm();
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
    toForm: (cfg): { warnMb: number | undefined; blockMb: number | undefined } => ({
      warnMb: cfg.warnBytes / (1024 * 1024),
      blockMb: cfg.blockBytes / (1024 * 1024),
    }),
    initial: { warnMb: undefined, blockMb: undefined },
  });
  const { warnMb, blockMb } = sizeCapEditor.form;
  const setWarnMb = (value: number | undefined) => sizeCapEditor.patch({ warnMb: value });
  const setBlockMb = (value: number | undefined) => sizeCapEditor.patch({ blockMb: value });

  const storageEditor = useEditorForm({
    data: readyData(storageQuery),
    key: (cfg) => cfg.activeBackend ?? "storage",
    toForm: (cfg) => ({ backend: cfg.activeBackend }),
    initial: { backend: "" },
  });
  const storageBackend = storageEditor.form.backend;
  const setStorageBackend = (value: string) =>
    storageEditor.patch({ backend: value });

  if (accessLoading) return <LoadingSpinner />;
  if (!allowed) {
    return (
      <SettingsPageLayout title="Script packages">
        <AccessDenied />
      </SettingsPageLayout>
    );
  }

  const installState = readyData(installStateQuery);
  const sizeCap = readyData(sizeCapQuery);
  const storage = readyData(storageQuery);
  const satellites = readyData(satellitesQuery)?.items ?? [];
  // Reads that only fill in values: a failed one is named in one alert (with
  // a retry) instead of showing as "unknown", "never" or an empty list.
  const failedReads = [
    { label: "install state", read: installStateQuery },
    { label: "registry", read: registryQuery },
    { label: "size limits", read: sizeCapQuery },
    { label: "storage", read: storageQuery },
    { label: "storage backends", read: backendsQuery },
    { label: "satellite sync", read: satellitesQuery },
    { label: "blob clean-up", read: blobGcQuery },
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

  const handleGc = async () => {
    setError(null);
    try {
      const res = await gcMutation.mutateAsync({});
      if (!res.ran && res.reason) setError(res.reason);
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
    try {
      await setRegistryMutation.mutateAsync({
        registryUrl: registryUrl.trim(),
        // Scoped registries are not editable in this UI yet; preserve them.
        scopedRegistries: registryConfig?.scopedRegistries ?? [],
        ignoreScripts,
        // Write-only: only send when the admin typed something. A blank field
        // leaves the stored token untouched.
        ...(authTokenInput.length > 0 ? { authToken: authTokenInput } : {}),
      });
      setAuthTokenInput("");
    } catch (error_) {
      setError(extractErrorMessage(error_));
    }
  };

  const handleClearAuthToken = async () => {
    setError(null);
    try {
      // Empty string clears the stored token (per the backend handler).
      await setRegistryMutation.mutateAsync({
        registryUrl: registryUrl.trim(),
        scopedRegistries: registryConfig?.scopedRegistries ?? [],
        ignoreScripts,
        authToken: "",
      });
      setAuthTokenInput("");
    } catch (error_) {
      setError(extractErrorMessage(error_));
    }
  };

  const handleSaveSizeCap = async () => {
    setError(null);
    const warn = warnMb ?? Number.NaN;
    const block = blockMb ?? Number.NaN;
    if (!Number.isFinite(warn) || !Number.isFinite(block) || warn <= 0 || block <= 0) {
      setError("Size thresholds must be positive numbers (MB).");
      return;
    }
    try {
      await setSizeCapMutation.mutateAsync({
        warnBytes: mbToBytes(warn),
        blockBytes: mbToBytes(block),
      });
    } catch (error_) {
      setError(extractErrorMessage(error_));
    }
  };

  const handleSaveStorageBackend = async () => {
    setError(null);
    if (!storageBackend) return;
    try {
      await setStorageBackendMutation.mutateAsync({ backend: storageBackend });
    } catch (error_) {
      setError(extractErrorMessage(error_));
    }
  };

  const handleMigrate = async () => {
    setError(null);
    if (!migrateTarget) return;
    const confirmed = await confirm({
      title: "Migrate storage backend",
      description: `Copy every blob to "${migrateTarget}", verify by content hash, then atomically switch the active backend. Installs are paused until the migration completes. Continue?`,
      confirmLabel: "Migrate",
      variant: "warning",
    });
    if (!confirmed) return;
    try {
      const res = await migrateMutation.mutateAsync({ target: migrateTarget });
      if (!res.started && res.reason) setError(res.reason);
    } catch (error_) {
      setError(extractErrorMessage(error_));
    }
  };

  const overWarn =
    installState && sizeCap
      ? installState.totalSizeBytes > sizeCap.warnBytes
      : false;

  const blobGc = readyData(blobGcQuery);
  const audit = readyData(auditQuery);
  const auditAdvisories = audit?.advisories ?? [];
  const auditState = audit?.state;
  const auditStatus = auditPostureKind({
    total: auditAdvisories.length,
    counts: auditState?.counts,
  });
  const availableBackends = readyData(backendsQuery)?.backends ?? [];
  const migrating = storage?.migrationStatus === "migrating";
  const migrationTargets = availableBackends.filter(
    (b) => b !== storage?.activeBackend,
  );

  return (
    <SettingsPageLayout title="Script packages">
      <div className="space-y-6">
      {error && (
        <Alert variant="error">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {failedReads.length > 0 && (
        <Alert variant="error">
          <AlertTitle>Some settings could not be loaded</AlertTitle>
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
        hero={
          installState?.totalSizeBytes === undefined
            ? "—"
            : formatBytes(installState.totalSizeBytes)
        }
        caption="installed size"
        trailing={
          <>
            <StatusBadge
              size="sm"
              status={installStatusKind(installState?.status)}
              label={installState?.status ?? "unknown"}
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
              <p className="text-xs text-status-down-text">
                {installState.errorMessage}
              </p>
            )}
            {overWarn && sizeCap && (
              <p className="text-xs text-muted-foreground">
                Resolved size exceeds the {formatBytes(sizeCap.warnBytes)}{" "}
                warning threshold.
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
        hero={audit ? String(auditAdvisories.length) : "—"}
        caption={
          auditQuery.state === "error"
            ? "not loaded"
            : audit
              ? auditAdvisories.length === 0
                ? "clean"
                : "open advisories"
              : "loading"
        }
        trailing={
          auditMutation.allowed ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleAudit}
              disabled={auditMutation.isPending || migrating}
            >
              <RefreshCw
                className={cn(
                  "h-4 w-4",
                  auditMutation.isPending && !isLowPower && "animate-spin",
                )}
              />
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
            Runs <code>bun audit</code> against the installed package tree once a
            day and notifies managers when a new vulnerability appears. Findings
            below cover every severity.
          </p>
          {auditState?.errorMessage && (
            <p className="text-xs text-status-down-text">
              Last audit failed: {auditState.errorMessage}
            </p>
          )}
          <QueryBoundary
            query={auditQuery}
            resource="audit findings"
            loading={<LoadingSpinner />}
            isEmpty={(data) => data.advisories.length === 0}
            empty={
              <p className="text-sm text-muted-foreground italic">
                No known vulnerabilities in the installed tree.
              </p>
            }
          >
            {(data) => (
            <SurfaceList>
              {data.advisories.map((a) => (
                <SurfaceListRow key={`${a.packageName} ${a.advisoryId}`}>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate font-mono text-sm">
                      {a.packageName}{" "}
                      <span className="text-muted-foreground">
                        {a.vulnerableVersions}
                      </span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {isHttpUrl(a.url) ? (
                        <a
                          href={a.url}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:underline"
                        >
                          {a.title || a.advisoryId}
                        </a>
                      ) : (
                        a.title || a.advisoryId
                      )}
                    </span>
                  </span>
                  <StatusBadge
                    size="sm"
                    status={auditSeverityToKind({ severity: a.severity })}
                    label={a.severity}
                  />
                </SurfaceListRow>
              ))}
            </SurfaceList>
            )}
          </QueryBoundary>
        </div>
      </SummaryPanel>

      {/* Allowlist */}
      <SettingsSection
        id="packages"
        title="Allowed packages"
        description="Pinned, lightweight pure-JS packages scripts may import. Disable a package to keep its pin without installing it."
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
                placeholder="lodash or @scope/name"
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
            <p className="text-xs text-destructive">{versionError}</p>
          )}

          <QueryBoundary
            query={packagesQuery}
            resource="packages"
            loading={<LoadingSpinner />}
            isEmpty={(data) => data.items.length === 0}
            empty={
              <p className="text-sm text-muted-foreground italic">
                No packages yet. Add pinned, lightweight pure-JS packages.
              </p>
            }
          >
            {(data) => (
            <SurfaceList>
              {data.items.map((pkg) => (
                <SurfaceListRow key={pkg.name}>
                  <span className="flex min-w-0 items-center gap-2 truncate font-mono text-sm">
                    <Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    {pkg.name}@{pkg.version}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    {setEnabledMutation.allowed ? (
                      <Toggle
                        aria-label={`Enable ${pkg.name}`}
                        checked={pkg.enabled}
                        onCheckedChange={(enabled) =>
                          setEnabledMutation.mutate({ name: pkg.name, enabled })
                        }
                      />
                    ) : (
                      <StatusBadge
                        size="sm"
                        status={pkg.enabled ? "up" : "paused"}
                        label={pkg.enabled ? "Enabled" : "Disabled"}
                      />
                    )}
                    {removeMutation.allowed && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-destructive"
                        aria-label={`Remove ${pkg.name}`}
                        onClick={() =>
                          removeMutation.mutate({ name: pkg.name })
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </SurfaceListRow>
              ))}
            </SurfaceList>
            )}
          </QueryBoundary>
        </div>
      </SettingsSection>

      {/* Advanced configuration — collapsed by default so the common case
          (install state + allowlist above) stays the focus. Registry /
          storage are read-only summaries; the storage section also holds
          the rare, destructive migrate flow behind a confirmation modal. */}
      <SettingsSection
        id="advanced"
        title="Advanced"
        description="Registry, storage backend, size caps, blob cleanup and satellite sync."
      >
        <div>
          <Accordion type="multiple" className="w-full">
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
                    aria-label="Ignore install scripts"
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
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveRegistry}
                    disabled={
                      !registryUrl.trim() || setRegistryMutation.isPending
                    }
                  >
                    Save registry
                  </Button>
                  {registryConfig?.hasAuthToken && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={handleClearAuthToken}
                      disabled={setRegistryMutation.isPending}
                    >
                      Clear token
                    </Button>
                  )}
                </div>
                )}
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="storage" className="border-b">
              <AccordionTrigger className="text-sm hover:no-underline">
                <span className="flex items-center gap-2">
                  Storage backend
                  {migrating && (
                    <Badge variant="secondary" className="font-normal">
                      <RefreshCw
                        className={cn(
                          "mr-1 h-3 w-3",
                          !isLowPower && "animate-spin",
                        )}
                      />
                      migrating
                    </Badge>
                  )}
                </span>
              </AccordionTrigger>
              <AccordionContent className="space-y-3 text-sm">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-48">
                    <Label htmlFor="active-backend">Active backend</Label>
                    <Select
                      value={storageBackend}
                      onValueChange={setStorageBackend}
                      disabled={migrating || !setStorageBackendMutation.allowed}
                    >
                      <SelectTrigger id="active-backend">
                        <SelectValue placeholder="Select backend" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableBackends.map((b) => (
                          <SelectItem key={b} value={b}>
                            {b}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {setStorageBackendMutation.allowed && (
                  <Button
                    type="button"
                    onClick={handleSaveStorageBackend}
                    disabled={
                      !storageBackend ||
                      storageBackend === storage?.activeBackend ||
                      migrating ||
                      setStorageBackendMutation.isPending
                    }
                  >
                    Set active
                  </Button>
                  )}
                  {migrating && (
                    <Badge variant="secondary">
                      <RefreshCw
                        className={cn(
                          "mr-1 h-3 w-3",
                          !isLowPower && "animate-spin",
                        )}
                      />
                      migrating to {storage?.migrationTarget} (
                      {storage?.migratedCount} copied)
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Setting the active backend does not move existing blobs - use
                  Migrate below to copy them. Use this only for an initial
                  selection or when both backends already hold every blob.
                </p>

                {storage?.migrationStatus === "error" &&
                  storage.migrationError && (
                    <p className="text-xs text-status-down-text">
                      Migration failed: {storage.migrationError}
                    </p>
                  )}
                {storage?.migrationStatus === "completed" && (
                  <p className="text-xs text-status-up-text">
                    Migration complete. Active backend is now{" "}
                    {storage.activeBackend}.
                  </p>
                )}

                {/* Migrate: copy all blobs to a target backend, then flip.
                    Guarded by a confirmation modal so the destructive flow
                    is never a single stray click. */}
                {migrateMutation.allowed && migrationTargets.length > 0 && (
                  <div className="flex items-end gap-2">
                    <div className="w-48">
                      <Label htmlFor="migrate-target">Migrate blobs to</Label>
                      <Select
                        value={migrateTarget}
                        onValueChange={setMigrateTarget}
                        disabled={migrating}
                      >
                        <SelectTrigger id="migrate-target">
                          <SelectValue placeholder="Select target backend" />
                        </SelectTrigger>
                        <SelectContent>
                          {migrationTargets.map((b) => (
                            <SelectItem key={b} value={b}>
                              {b}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      type="button"
                      onClick={() => void handleMigrate()}
                      disabled={
                        !migrateTarget || migrating || migrateMutation.isPending
                      }
                    >
                      <RefreshCw className="h-4 w-4" />
                      Migrate
                    </Button>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Migration copies every blob to the target, verifies each by
                  content hash, then atomically switches the active backend.
                  Reads fall back across both backends while it runs, so
                  scripts keep working. Installs are paused during a migration.
                </p>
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
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-40">
                    <Label htmlFor="warn-mb">Warn at</Label>
                    <NumberInput
                      id="warn-mb"
                      value={warnMb}
                      onChange={setWarnMb}
                      optional
                      min={1}
                      unit="MB"
                      disabled={!setSizeCapMutation.allowed}
                      placeholder="150"
                    />
                  </div>
                  <div className="w-40">
                    <Label htmlFor="block-mb">Block at</Label>
                    <NumberInput
                      id="block-mb"
                      value={blockMb}
                      onChange={setBlockMb}
                      optional
                      min={1}
                      unit="MB"
                      disabled={!setSizeCapMutation.allowed}
                      placeholder="300"
                    />
                  </div>
                  {setSizeCapMutation.allowed && (
                  <Button
                    type="button"
                    onClick={handleSaveSizeCap}
                    disabled={
                      warnMb === undefined ||
                      blockMb === undefined ||
                      setSizeCapMutation.isPending
                    }
                  >
                    Save thresholds
                  </Button>
                  )}
                </div>
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="gc" className="border-b">
              <AccordionTrigger className="text-sm hover:no-underline">
                <span className="flex items-center gap-2">
                  <Recycle className="h-3.5 w-3.5 text-muted-foreground" />
                  Storage cleanup
                </span>
              </AccordionTrigger>
              <AccordionContent className="space-y-3 text-sm">
                <p className="text-xs text-muted-foreground">
                  Garbage collection prunes content-addressed blobs no longer
                  referenced by the current or recently-superseded package set,
                  reclaiming Postgres / S3 storage. It runs automatically once a
                  day; unreferenced blobs are kept for a grace period before
                  deletion so in-flight syncs are never disrupted.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">Last run:</span>
                  <Badge variant="secondary">
                    {blobGc?.lastRunAt
                      ? formatDateTime(blobGc.lastRunAt)
                      : "never"}
                  </Badge>
                  {blobGc && blobGc.lastRunAt && (
                    <Badge variant="secondary">
                      {blobGc.lastDeleted} blob(s),{" "}
                      {formatBytes(blobGc.lastBytesReclaimed)} reclaimed
                    </Badge>
                  )}
                </div>
                {blobGc && blobGc.totalBytesReclaimed > 0 && (
                  <div className="text-xs text-muted-foreground">
                    Total reclaimed to date:{" "}
                    {formatBytes(blobGc.totalBytesReclaimed)}
                  </div>
                )}
                {gcMutation.allowed && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleGc}
                    disabled={gcMutation.isPending || migrating}
                  >
                    <Recycle className="h-4 w-4" />
                    {gcMutation.isPending ? "Cleaning up…" : "Run cleanup now"}
                  </Button>
                )}
              </AccordionContent>
            </AccordionItem>

            {satellites.length > 0 && (
              <AccordionItem value="satellites" className="border-b-0">
                <AccordionTrigger className="text-sm hover:no-underline">
                  Satellite sync
                </AccordionTrigger>
                <AccordionContent>
                  <SurfaceList>
                    {satellites.map((s) => (
                      <SurfaceListRow key={s.satelliteId}>
                        <span className="truncate font-mono text-sm">
                          {s.satelliteId}
                        </span>
                        <StatusBadge
                          size="sm"
                          status={satelliteSyncKind(s.status)}
                          label={s.status}
                        />
                      </SurfaceListRow>
                    ))}
                  </SurfaceList>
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
 * shows install state + size, summarises registry / storage config, and
 * surfaces per-satellite sync status. Readable with `script-packages.read`;
 * every control that changes something is gated on its own procedure
 * (`script-packages.manage`).
 */
export const ScriptPackagesSettingsPage = wrapInSuspense(SettingsContent);
