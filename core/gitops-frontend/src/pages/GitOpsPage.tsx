import {
  accessApiRef,
  useApi,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import { gitopsAccess } from "@checkstack/gitops-common";
import { SettingsPageLayout, SettingsSection } from "@checkstack/ui";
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
          description="Git repositories Checkstack syncs from. Provider tokens are stored as secrets."
        >
          <ProviderList />
        </SettingsSection>
      )}
      {showStatus && (
        <SettingsSection
          id="status"
          title="Sync status"
          description="Objects managed by GitOps and orphans waiting for a decision."
        >
          <ProvenanceStatus />
        </SettingsSection>
      )}
    </SettingsPageLayout>
  );
};
