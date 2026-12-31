import {
  accessApiRef,
  useApi,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { gitopsAccess, gitopsRoutes } from "@checkstack/gitops-common";
import { linkClass, SettingsPageLayout, SettingsSection } from "@checkstack/ui";
import { ProviderList } from "../components/ProviderList";
import { ProvenanceStatus } from "../components/ProvenanceStatus";

/**
 * Settings > Organization > GitOps. Providers and Sync status are sections the
 * settings shell switches between; GitOps secrets are managed on
 * Settings > Secrets (filtered to "Used by GitOps providers").
 */
export const GitOpsPage = () => {
  const accessApi = useApi(accessApiRef);
  const { allowed: canRead, loading: accessLoading } = accessApi.useAccess(
    gitopsAccess.provider.read,
  );
  const { allowed: canReadKinds } = accessApi.useAccess(gitopsAccess.kinds.read);
  const showProviders = useSettingsSectionShown("providers");
  const showStatus = useSettingsSectionShown("status");

  return (
    <SettingsPageLayout
      width="table"
      title="GitOps"
      loading={accessLoading}
      allowed={canRead}
    >
      {showProviders && (
        <SettingsSection
          id="providers"
          title="Providers"
          description={
            canReadKinds ? (
              <>
                The Git repositories Checkstack reads. How to write the files is in the{" "}
                <Link to={resolveRoute(gitopsRoutes.routes.kinds)} className={linkClass}>
                  GitOps file reference
                </Link>
                .
              </>
            ) : (
              "The Git repositories Checkstack reads."
            )
          }
        >
          <ProviderList />
        </SettingsSection>
      )}
      {showStatus && (
        <SettingsSection
          id="status"
          title="Sync status"
          description="Everything Checkstack created from Git, and what waits for your decision because its file is gone."
        >
          <ProvenanceStatus />
        </SettingsSection>
      )}
    </SettingsPageLayout>
  );
};
