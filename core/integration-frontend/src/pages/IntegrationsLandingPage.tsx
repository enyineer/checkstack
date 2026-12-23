import { Link } from "react-router";
import {
  SettingsPageLayout,
  SettingsSection,
  EmptyState,
  LoadingSpinner,
  QueryErrorState,
} from "@checkstack/ui";
import { Webhook } from "lucide-react";
import type { PluginIcon } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { IntegrationApi, integrationRoutes } from "@checkstack/integration-common";
import { ProviderCard } from "../components/ProviderCard";

/** One provider tile; it counts the provider's connections so a new admin sees what is set up. */
const ConnectedProviderCard = ({
  provider,
}: {
  provider: { qualifiedId: string; icon?: PluginIcon; displayName: string; description?: string };
}) => {
  const client = usePluginClient(IntegrationApi);
  const summaries = client.listConnectionSummaries.useGatedQuery({
    providerId: provider.qualifiedId,
  });
  return (
    <ProviderCard
      icon={provider.icon}
      displayName={provider.displayName}
      description={provider.description}
      connectionCount={summaries.state === "ready" ? summaries.data.length : undefined}
    />
  );
};

/** "Jira, GoAlert and Webex" from a list of names. */
function joinNames({ names }: { names: string[] }): string {
  if (names.length <= 1) return names[0] ?? "other tools";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Integrations landing page — lists every registered integration provider
 * and links each to its connection-management page. This is the entry
 * point reached from the "Integrations" user-menu item; the per-provider
 * `ProviderConnectionsPage` lives at `/connections/:providerId`.
 *
 * Every provider declares a connection `config`, so every tile links to its
 * connection management.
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
      <SettingsPageLayout title="Integrations" allowed={false} loading={false}>
        {null}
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
  // Alphabetical, so the order does not depend on which plugin loaded first.
  const providers = providersRead.data.toSorted((a, b) =>
    a.displayName.localeCompare(b.displayName),
  );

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
      description={`Accounts Checkstack uses to talk to ${joinNames({
        names: providers.map((provider) => provider.displayName),
      })}.`}
    >
      <SettingsSection
        id="providers"
        title="Providers"
        description="Open a provider to add or change its connections. To send people notifications by Slack, Teams, Webex or email, set up a channel under Notification routing instead."
      >
        <div className="grid gap-[var(--d-gap)] sm:grid-cols-2 lg:grid-cols-3">
          {providers.map((provider) => (
            <Link
              key={provider.qualifiedId}
              className="group block h-full no-underline"
              to={resolveRoute(integrationRoutes.routes.connections, {
                providerId: provider.qualifiedId,
              })}
            >
              <ConnectedProviderCard provider={provider} />
            </Link>
          ))}
        </div>
      </SettingsSection>
    </SettingsPageLayout>
  );
};
