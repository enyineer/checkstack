import React from "react";
import {
  readyData,
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { useSignal } from "@checkstack/signal-frontend";
import {
  ScriptPackagesApi,
  SCRIPT_PACKAGES_AUDIT_COMPLETED_SIGNAL,
} from "@checkstack/script-packages-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  Button,
  Disclosure,
  QueryBoundary,
  QueryErrorState,
  SettingsPageLayout,
  SettingsSection,
  useConfirm,
} from "@checkstack/ui";
import { AddPackageForm } from "../components/AddPackageForm";
import { AllowedPackagesTable } from "../components/AllowedPackagesTable";
import { InstalledSection } from "../components/InstalledSection";
import { PackageStorageSummary } from "../components/PackageStorageSummary";
import { RegistrySettings } from "../components/RegistrySettings";
import { SatelliteSyncTable } from "../components/SatelliteSyncTable";
import { SecurityCheckSection } from "../components/SecurityCheckSection";
import { SizeLimitSettings } from "../components/SizeLimitSettings";
import { nothingToInstall } from "./script-packages.logic";

const SettingsContent: React.FC = () => {
  const client = usePluginClient(ScriptPackagesApi);
  const accessApi = useApi(accessApiRef);
  const confirm = useConfirm();
  // The page is readable with the read rule (derived from the list procedure);
  // every control that changes something is gated by its own mutation below.
  const { allowed, loading: accessLoading } = accessApi.useProcedureAccess(
    ScriptPackagesApi.contract.listPackages,
  );

  const packagesRead = client.listPackages.useGatedQuery();
  const installRead = client.getInstallState.useGatedQuery({});
  // gcTime 0: these two seed forms once, so a cached copy from before a save
  // must never come first.
  const registryRead = client.getRegistryConfig.useGatedQuery(undefined, { gcTime: 0, keepOnError: true });
  const sizeRead = client.getSizeCapConfig.useGatedQuery(undefined, { gcTime: 0, keepOnError: true });
  const satellitesRead = client.listSatelliteSyncState.useGatedQuery();
  const auditRead = client.getAuditState.useGatedQuery();

  // A check that ends (daily or on demand) shows its result at once.
  useSignal(SCRIPT_PACKAGES_AUDIT_COMPLETED_SIGNAL, () => {
    void auditRead.refetch();
  });

  /** Why an install or a check did not start; both answer instead of failing. */
  const [notStarted, setNotStarted] = React.useState<{ title: string; reason: string }>();
  const [ownRegistry, setOwnRegistry] = React.useState(false);

  const canAdd = client.addPackage.useGatedMutation().allowed;
  const removeMutation = client.removePackage.useGatedMutation();
  const setEnabledMutation = client.setPackageEnabled.useGatedMutation({
    toast: { fail: "Could not change the package" },
  });
  const installMutation = client.installNow.useGatedMutation({
    toast: { fail: "Could not start the installation" },
    onSuccess: ({ started, reason }) =>
      setNotStarted(
        started ? undefined : { title: "Nothing was installed", reason: reason ?? "Try again." },
      ),
  });
  const auditMutation = client.auditNow.useGatedMutation({
    toast: { fail: "Could not start the check" },
    onSuccess: ({ ran, reason }) =>
      setNotStarted(
        ran ? undefined : { title: "The packages were not checked", reason: reason ?? "Try again." },
      ),
  });

  const onRemove = (name: string) =>
    void confirm.confirmAction({
      action: "remove",
      type: "package",
      name,
      effect: "Scripts that import it stop working after the next installation.",
      run: () => removeMutation.mutateAsync({ name }),
    });

  const satellites = readyData(satellitesRead)?.items ?? [];
  const empty = nothingToInstall({
    packages: readyData(packagesRead)?.items,
    state: readyData(installRead),
  });
  const loading =
    accessLoading || packagesRead.state === "loading" || installRead.state === "loading";

  return (
    <SettingsPageLayout title="Script packages" allowed={allowed} loading={loading}>
      <div className="space-y-6">
        {notStarted && (
          <Alert tone="danger">
            <AlertContent>
              <AlertTitle>{notStarted.title}</AlertTitle>
              <AlertDescription>{notStarted.reason}</AlertDescription>
            </AlertContent>
          </Alert>
        )}

        {!empty && (
          <QueryBoundary query={installRead} resource="installed packages">
            {(state) => (
              <InstalledSection
                state={state}
                sizeLimit={readyData(sizeRead)}
                canInstall={installMutation.allowed}
                installing={installMutation.isPending}
                onInstall={() => installMutation.mutate({})}
              />
            )}
          </QueryBoundary>
        )}

        <SettingsSection
          id="packages"
          title="Allowed packages"
          description={
            empty
              ? "The npm packages that scripts may import, each in one exact version."
              : "The npm packages that scripts may import, each in one exact version. A package that is off stays in the list and is not installed."
          }
        >
          <div className="space-y-4">
            <QueryBoundary query={packagesRead} resource="packages">
              {({ items }) => (
                <AllowedPackagesTable
                  packages={items}
                  canToggle={setEnabledMutation.allowed}
                  canRemove={removeMutation.allowed}
                  onToggle={(change) => setEnabledMutation.mutate(change)}
                  onRemove={onRemove}
                />
              )}
            </QueryBoundary>
            {canAdd && <AddPackageForm />}
            {empty && !ownRegistry && (
              <Button variant="link" size="inline" className="text-sm" onClick={() => setOwnRegistry(true)}>
                Use the npm registry of your company
              </Button>
            )}
          </div>
        </SettingsSection>

        {!empty && (
          <QueryBoundary query={auditRead} resource="result of the security check">
            {({ state, advisories }) => (
              <SecurityCheckSection
                state={state}
                advisories={advisories}
                canCheck={auditMutation.allowed}
                checking={auditMutation.isPending}
                onCheck={() => auditMutation.mutate({})}
              />
            )}
          </QueryBoundary>
        )}

        {(!empty || ownRegistry) && (
          <SettingsSection
            id="advanced"
            title="More settings"
            description="Where packages come from, where they are stored and how large they may get."
          >
            <div className="space-y-4">
              <Disclosure label="npm registry" keepMounted defaultOpen={ownRegistry}>
                <div className="mt-3">
                  <QueryBoundary query={registryRead} resource="npm registry">
                    {(config) => <RegistrySettings config={config} />}
                  </QueryBoundary>
                </div>
              </Disclosure>
              {!empty && (
                <>
                  <Disclosure label="Size limit" keepMounted>
                    <div className="mt-3">
                      <QueryBoundary query={sizeRead} resource="size limit">
                        {(config) => <SizeLimitSettings config={config} />}
                      </QueryBoundary>
                    </div>
                  </Disclosure>
                  <Disclosure label="Where packages are stored">
                    <div className="mt-3">
                      <PackageStorageSummary />
                    </div>
                  </Disclosure>
                  {satellitesRead.state === "error" && (
                    <QueryErrorState
                      compact
                      error={satellitesRead.error}
                      resource="satellites"
                      onRetry={() => void satellitesRead.refetch()}
                    />
                  )}
                  {satellites.length > 0 && (
                    <Disclosure label="Packages on satellites">
                      <SatelliteSyncTable rows={satellites} />
                    </Disclosure>
                  )}
                </>
              )}
            </div>
          </SettingsSection>
        )}
      </div>
    </SettingsPageLayout>
  );
};

/**
 * Settings > Script packages: which npm packages scripts may import, whether
 * they are installed and safe, and where they come from. While nothing is
 * allowed yet it shows that one step only. Readable with
 * `script-packages.read`; every control that changes something is gated on its
 * own procedure (`script-packages.manage`).
 */
export const ScriptPackagesSettingsPage = wrapInSuspense(SettingsContent);
