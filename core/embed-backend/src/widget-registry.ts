import { createExtensionPoint } from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import type { WidgetDeclaration } from "@checkstack/embed-common";

/**
 * A widget a plugin has contributed, as the registry stores it: the declaration
 * plus the qualified id (`<pluginId>.<localId>`) and the owning plugin id.
 */
export interface RegisteredWidget extends WidgetDeclaration {
  /** `<pluginId>.<localId>`, the id hosts pass back to `resolveWidgetData`. */
  qualifiedId: string;
  /** The plugin that contributed the widget. */
  ownerPluginId: string;
}

/**
 * The widget registry the embed platform keeps: every contributed widget, keyed
 * by its qualified id. Domain plugins contribute through the extension point;
 * the platform reads the registry to answer `embed.listWidgets`.
 */
export interface WidgetRegistry {
  /** Register a declaration owned by `plugin`. */
  register(declaration: WidgetDeclaration, plugin: PluginMetadata): void;
  /** Every registered widget. */
  list(): RegisteredWidget[];
  /** One widget by its qualified id. */
  get(qualifiedId: string): RegisteredWidget | undefined;
}

/** The handle a contributing plugin receives from {@link widgetExtensionPoint}. */
export interface WidgetExtensionPoint {
  /** Contribute a widget (its surface, appliesTo, data source and layout). */
  register(declaration: WidgetDeclaration): void;
}

/**
 * Extension point so any plugin can contribute a widget to the embed platform.
 * The platform owns the point; domain plugins (health checks, problems,
 * incidents, maintenance, SLOs, ...) supply the declarations. See
 * `.claude/rules/dependencies.md`.
 */
export const widgetExtensionPoint =
  createExtensionPoint<WidgetExtensionPoint>("embed.widget");
