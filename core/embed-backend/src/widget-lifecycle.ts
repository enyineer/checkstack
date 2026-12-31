import {
  emitResourceLifecycle,
  type EmitHookFn,
} from "@checkstack/backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import {
  embedResourceTypes,
  type EmbedWidgetSurfaceSettings,
  type WidgetSurface,
} from "@checkstack/embed-common";

/**
 * The `core.resource.created|updated|deleted` announcements of the embed
 * `widget` resource type.
 *
 * Widgets are CODE-registered definitions, not rows, so their lifecycle is:
 * - created: a plugin registered the widget (every boot, and a plugin
 *   installed at runtime),
 * - updated: an admin changed the per-surface toggles that decide whether the
 *   widget is shown (`changedFields` names the surfaces),
 * - deleted: the contributing plugin was uninstalled.
 *
 * Registration happens before the hook emitter exists (`afterPluginsReady`),
 * so announcements made earlier are buffered and flushed by {@link ready}.
 *
 * Transaction exception (documented, accepted): none of these announcements
 * has a database write of its own to share a transaction with. created and
 * deleted follow in-memory registry changes, and updated follows a settings
 * write the platform performs through `env.registerSettings` `onChange`, so
 * `tx` is not available here. The outbox still records each event in its own
 * statement; nothing the plugin persists can be lost to a crash between a
 * write and its event, because the widget set is rebuilt from code on boot.
 */
export interface WidgetLifecycle {
  created(args: { ids: readonly string[] }): Promise<void>;
  updated(args: {
    ids: readonly string[];
    changedFields: readonly string[];
  }): Promise<void>;
  deleted(args: { ids: readonly string[] }): Promise<void>;
  /**
   * Announce from code that cannot wait (the registry is synchronous). A
   * failure is logged: nobody holds the promise that would carry it.
   */
  announce(args: { event: "created" | "deleted"; ids: readonly string[] }): void;
  /** Provide the emitter and flush what was announced before it existed. */
  ready(args: { emitHook: EmitHookFn; logger: Logger }): Promise<void>;
}

type Announcement =
  | { event: "created"; ids: readonly string[] }
  | { event: "updated"; ids: readonly string[]; changedFields: readonly string[] }
  | { event: "deleted"; ids: readonly string[] };

export function createWidgetLifecycle(): WidgetLifecycle {
  let emitHook: EmitHookFn | undefined;
  let logger: Logger | undefined;
  const pending: Announcement[] = [];

  const send = async (announcement: Announcement): Promise<void> => {
    const emit = emitHook;
    if (!emit) {
      pending.push(announcement);
      return;
    }
    {
      switch (announcement.event) {
        case "created": {
          await emitResourceLifecycle({
            emitHook: emit,
            event: "created",
            resourceType: embedResourceTypes.widget,
            ids: announcement.ids,
          });
          break;
        }
        case "updated": {
          await emitResourceLifecycle({
            emitHook: emit,
            event: "updated",
            resourceType: embedResourceTypes.widget,
            ids: announcement.ids,
            changedFields: announcement.changedFields,
          });
          break;
        }
        case "deleted": {
          await emitResourceLifecycle({
            emitHook: emit,
            event: "deleted",
            resourceType: embedResourceTypes.widget,
            ids: announcement.ids,
          });
          break;
        }
      }
    }
  };

  return {
    created: ({ ids }) => send({ event: "created", ids }),
    updated: ({ ids, changedFields }) =>
      send({ event: "updated", ids, changedFields }),
    deleted: ({ ids }) => send({ event: "deleted", ids }),
    announce: ({ event, ids }) => {
      void send({ event, ids }).catch((error: unknown) => {
        logger?.error(
          `Could not announce that embed widget ${ids.join(", ")} was ${event}: ${extractErrorMessage(error)}`,
        );
      });
    },
    async ready({ emitHook: emit, logger: log }) {
      emitHook = emit;
      logger = log;
      for (const announcement of pending.splice(0)) {
        await send(announcement);
      }
    },
  };
}

const SURFACE_KEYS = {
  "entity-section": "entitySection",
  "entity-card": "entityCard",
  home: "home",
} as const satisfies Record<WidgetSurface, keyof EmbedWidgetSurfaceSettings>;

/**
 * Which widgets an admin change of the surface toggles affected: a widget
 * whose id entered or left a surface's deny list, and every widget of a surface
 * that was switched on or off. `changedFields` are the settings keys touched.
 */
export function diffSurfaceSettings({
  previous,
  next,
  widgets,
}: {
  previous: EmbedWidgetSurfaceSettings;
  next: EmbedWidgetSurfaceSettings;
  widgets: ReadonlyArray<{ qualifiedId: string; surface: WidgetSurface }>;
}): { ids: string[]; changedFields: string[] } {
  const ids = new Set<string>();
  const changedFields: string[] = [];
  for (const surface of Object.keys(SURFACE_KEYS) as WidgetSurface[]) {
    const key = SURFACE_KEYS[surface];
    const before = previous[key];
    const after = next[key];
    const beforeOff = new Set(before.disabledWidgetIds);
    const afterOff = new Set(after.disabledWidgetIds);
    const toggled = [
      ...[...beforeOff].filter((id) => !afterOff.has(id)),
      ...[...afterOff].filter((id) => !beforeOff.has(id)),
    ];
    const enabledChanged = before.enabled !== after.enabled;
    if (toggled.length === 0 && !enabledChanged) continue;
    changedFields.push(key);
    for (const id of toggled) ids.add(id);
    if (enabledChanged) {
      for (const widget of widgets) {
        if (widget.surface === surface) ids.add(widget.qualifiedId);
      }
    }
  }
  return { ids: [...ids], changedFields };
}

/**
 * The `beforeChange` / `onChange` pair of the surface-settings registration:
 * the stored value an update replaces is captured before the write so the
 * change callback can announce which widgets it affected (a request-scoped
 * hand-off between the two callbacks of ONE update). The first write (no
 * previous value) announces nothing.
 */
export function createSurfaceSettingsLifecycle({
  lifecycle,
  listWidgets,
}: {
  lifecycle: Pick<WidgetLifecycle, "updated">;
  listWidgets: () => ReadonlyArray<{ qualifiedId: string; surface: WidgetSurface }>;
}): {
  beforeChange(args: { previous: EmbedWidgetSurfaceSettings | undefined }): void;
  onChange(args: { value: EmbedWidgetSurfaceSettings }): Promise<void>;
} {
  let previousSurfaces: EmbedWidgetSurfaceSettings | undefined;
  return {
    beforeChange: ({ previous }) => {
      previousSurfaces = previous;
    },
    onChange: async ({ value }) => {
      const previous = previousSurfaces;
      previousSurfaces = undefined;
      if (previous === undefined) return;
      const { ids, changedFields } = diffSurfaceSettings({
        previous,
        next: value,
        widgets: listWidgets(),
      });
      await lifecycle.updated({ ids, changedFields });
    },
  };
}
