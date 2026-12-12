import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  EmbedApi,
  WIDGET_SURFACES,
  type EmbedWidgetSurfaceSettings,
  type WidgetSurface,
} from "@checkstack/embed-common";
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  LoadingSpinner,
  QueryBoundary,
  SettingsPageLayout,
  SettingsSection,
} from "@checkstack/ui";

/**
 * Settings > Organization > Embeds: which host surfaces (entity sections,
 * entity cards, the home page) show embed widgets, and which widgets are off on
 * each. New widgets are on by default, so only the widgets an admin switched
 * off are stored.
 */

const SURFACE_LABELS: Record<WidgetSurface, string> = {
  "entity-section": "Entity sections",
  "entity-card": "Entity cards",
  home: "Home page",
};

const SURFACE_DESCRIPTIONS: Record<WidgetSurface, string> = {
  "entity-section": "A tab on a host entity page (Backstage, a dashboard, an external embed).",
  "entity-card": "A status card on a host entity overview.",
  home: "The host home page.",
};

const SURFACE_KEY: Record<WidgetSurface, keyof EmbedWidgetSurfaceSettings> = {
  "entity-section": "entitySection",
  "entity-card": "entityCard",
  home: "home",
};

interface RegisteredWidget {
  id: string;
  surface: WidgetSurface;
  title: string;
  ownerPluginId: string;
}

export function EmbedsSettingsPage(): React.ReactElement {
  const client = usePluginClient(EmbedApi);
  const settings = client.getSurfaces.useGatedQuery({}, { gcTime: 0 });
  const widgets = client.listWidgetTypes.useGatedQuery({});
  const update = client.setSurfaces.useMutation({
    toast: { ok: "Surface settings saved", fail: "Could not save the settings" },
  });

  return (
    <SettingsPageLayout title="Embeds">
      <QueryBoundary
        query={settings}
        resource="the surface settings"
        loading={<LoadingSpinner />}
      >
        {(current) => (
          <QueryBoundary
            query={widgets}
            resource="the widget list"
            loading={<LoadingSpinner />}
          >
            {(all) => (
              <SurfacesForm
                key={JSON.stringify(current)}
                current={current}
                widgets={all}
                saving={update.isPending}
                onSave={(value) => update.mutateAsync(value)}
              />
            )}
          </QueryBoundary>
        )}
      </QueryBoundary>
    </SettingsPageLayout>
  );
}

function SurfacesForm({
  current,
  widgets,
  saving,
  onSave,
}: {
  current: EmbedWidgetSurfaceSettings;
  widgets: readonly RegisteredWidget[];
  saving: boolean;
  onSave: (value: EmbedWidgetSurfaceSettings) => Promise<unknown>;
}): React.ReactElement {
  const [draft, setDraft] = useState<EmbedWidgetSurfaceSettings>(current);

  const setToggle = (
    surface: WidgetSurface,
    patch: Partial<EmbedWidgetSurfaceSettings["home"]>,
  ): void => {
    const key = SURFACE_KEY[surface];
    setDraft((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  };

  return (
    <div className="space-y-6">
      {WIDGET_SURFACES.map((surface) => {
        const toggle = draft[SURFACE_KEY[surface]];
        const surfaceWidgets = widgets.filter((widget) => widget.surface === surface);
        return (
          <SettingsSection
            key={surface}
            id={surface}
            title={SURFACE_LABELS[surface]}
            description={SURFACE_DESCRIPTIONS[surface]}
            actions={
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={toggle.enabled}
                  onCheckedChange={(enabled) => setToggle(surface, { enabled })}
                />
                Show widgets
              </label>
            }
          >
            {surfaceWidgets.length === 0 ? (
              <EmptyState
                title="No widgets yet"
                description="No plugin contributes a widget to this surface on this instance."
              />
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border bg-surface">
                {surfaceWidgets.map((widget) => {
                  const enabled = !toggle.disabledWidgetIds.includes(widget.id);
                  return (
                    <li
                      key={widget.id}
                      className="flex items-center justify-between gap-4 px-3 py-2"
                    >
                      <label className="flex items-center gap-3">
                        <Checkbox
                          checked={enabled}
                          disabled={!toggle.enabled}
                          onCheckedChange={(checked) =>
                            setToggle(surface, {
                              disabledWidgetIds: checked
                                ? toggle.disabledWidgetIds.filter((id) => id !== widget.id)
                                : [...toggle.disabledWidgetIds, widget.id],
                            })
                          }
                        />
                        <span className="text-sm font-medium text-foreground">
                          {widget.title}
                        </span>
                      </label>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary">{widget.ownerPluginId}</Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          {widget.id}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SettingsSection>
        );
      })}

      <Button onClick={() => void onSave(draft)} disabled={saving}>
        Save surface settings
      </Button>
    </div>
  );
}
