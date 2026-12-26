---
"@checkstack/embed-common": major
---

@checkstack/embed-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `INSTANCE_SYSTEM_CAP`, `MeasurableLayoutNode`, `WIDGET_LAYOUT_LIMITS`, `WIDGET_LINK_SCHEMES`, `WidgetElementType`, `WidgetLayoutPrimitiveType`, `WidgetLayoutSize`, `WidgetLinkScheme`, `embedCapabilities`, `isAllowedWidgetOpenUrl`, `measureWidgetLayout`, `parseWidgetUrl`, `widgetElementSchemas`, `widgetLayoutPrimitiveSchemas`, `widgetLinkUrlSchema`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
