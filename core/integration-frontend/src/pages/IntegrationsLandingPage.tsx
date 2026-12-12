import { Link } from "react-router";
import {
  AccessDenied,
  SettingsPageLayout,
  SettingsSection,
  EmptyState,
  LoadingSpinner,
  QueryErrorState,
} from "@checkstack/ui";
import { Webhook } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { IntegrationApi, integrationRoutes } from "@checkstack/integration-common";
import { ProviderCard } from "../components/ProviderCard";

/**
 * Integrations landing page — lists every registered integration provider
 * and links each to its connection-management page. This is the entry
 * point reached from the "Integrations" user-menu item; the per-provider
 * `ProviderConnectionsPage` lives at `/connections/:providerId`.
 *
 * Only providers that declare a `connectionSchema` (i.e. need site-wide
 * credentials) are actionable here; others are shown disabled so operators
 * understand why there's nothing to configure.
 */
export const IntegrationsLandingPage = () => {
  const client = usePluginClient(IntegrationApi);
  const providersRead = client.listProviders.useGatedQuery({});

  if (providersRead.state === "loading") {
    return (
      <SettingsPageLayout title="Integrations">
        <div className="flex items-center justify-center py-12">
          <LoadingSpinner />
        </div>
      </SettingsPageLayout>
    );
  }

  // A failed or denied read is never "No integration providers".
  if (providersRead.state === "denied" || providersRead.state === "idle") {
    return (
      <SettingsPageLayout title="Integrations">
        <AccessDenied />
      </SettingsPageLayout>
    );
  }
  if (providersRead.state === "error") {
    return (
      <SettingsPageLayout title="Integrations">
        <QueryErrorState
          error={providersRead.error}
          resource="integration providers"
          onRetry={() => void providersRead.refetch()}
        />
      </SettingsPageLayout>
    );
  }
  const providers = providersRead.data;

  if (providers.length === 0) {
    return (
      <SettingsPageLayout title="Integrations">
        <EmptyState
          icon={<Webhook className="h-12 w-12" />}
          title="No integration providers"
          description="Install an integration plugin (e.g. Jira, Teams, Webex) to manage its connections here."
        />
      </SettingsPageLayout>
    );
  }

  return (
    <SettingsPageLayout
      title="Integrations"
      description="Manage site-wide connections for your integration providers"
    >
      <SettingsSection
        id="providers"
        title="Providers"
        description="Integration providers installed on this instance. Open a configurable provider to manage its connections."
      >
        <div className="grid gap-[var(--d-gap)] sm:grid-cols-2 lg:grid-cols-3">
          {providers.map((provider) => {
            const card = (
              <ProviderCard
                icon={provider.icon}
                displayName={provider.displayName}
                description={provider.description}
                actionable={provider.hasConnectionSchema}
              />
            );

            if (!provider.hasConnectionSchema) {
              return (
                <div key={provider.qualifiedId} className="h-full">
                  {card}
                </div>
              );
            }

            return (
              <Link
                key={provider.qualifiedId}
                className="group block h-full no-underline"
                to={resolveRoute(integrationRoutes.routes.connections, {
                  providerId: provider.qualifiedId,
                })}
              >
                {card}
              </Link>
            );
          })}
        </div>
      </SettingsSection>
    </SettingsPageLayout>
  );
};
