import { CHANGES_SAVED } from "@checkstack/common";
import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  EmbedApi,
  embedWidgetSurfaceSettings,
} from "@checkstack/embed-common";
import {
  LoadingSpinner,
  QueryBoundary,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
} from "@checkstack/ui";

/**
 * Settings > Organization > Embeds: which host surfaces (entity sections,
 * entity cards, the home page) show embed widgets, and which widgets are off on
 * each. The form is rendered from the stored schema (`embedWidgetSurfaceSettings`),
 * so it cannot drift from what the backend and the AI tools validate: each
 * surface is a switch, and its hidden widgets are a multi-select of the
 * registered widgets (a deny list, so a widget a plugin adds later is on by
 * default).
 */
export function EmbedsSettingsPage(): React.ReactElement {
  const client = usePluginClient(EmbedApi);
  const settings = client.getSurfaces.useGatedQuery({}, { gcTime: 0 });
  const update = client.setSurfaces.useMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the settings" },
  });

  return (
    <SettingsPageLayout title="Embeds">
      <SettingsSection
        id="surfaces"
        title="Where widgets appear"
        description="Turn a place on or off, and hide individual widgets there. New widgets show up automatically."
      >
        <QueryBoundary
          query={settings}
          resource="the surface settings"
          loading={<LoadingSpinner />}
        >
          {(current) => (
            <SettingsForm
              id="field-embeds-surfaces"
              settings={embedWidgetSurfaceSettings}
              value={current}
              onSave={(value) => update.mutateAsync(value)}
              pending={update.isPending}
              saveLabel="Save changes"
            />
          )}
        </QueryBoundary>
      </SettingsSection>
    </SettingsPageLayout>
  );
}
