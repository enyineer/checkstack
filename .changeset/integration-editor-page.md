---
"@checkstack/integration-frontend": minor
"@checkstack/integration-common": minor
"@checkstack/common": minor
"@checkstack/ai-backend": patch
---

Integration connections are created and edited on a full page instead of a dialog: `/settings/integrations/:providerId/new` and `/settings/integrations/:providerId/:connectionId` (`integrationRoutes.routes.connectionCreate` / `connectionEdit`, gated on `createConnection` / `updateConnection`), placed below the provider's connection list in the breadcrumbs (Integrations / Jira / Prod Jira). "New connection" and the row's "Edit" navigate there.

The page has three sections: Connection (the name, with a hint to say where it points), the provider's settings (secrets stay blank to keep the stored value) and a new Test section. "Test connection" tries a new connection as drafted without saving it (`testProviderConnection`); while a stored secret is kept it tests the saved connection and says when your unsaved changes are not covered. The sticky save bar lists every blocker with a jump link instead of a silently disabled button, supports Ctrl/Cmd+S, and asks before leaving with unsaved changes. Server field errors still show inline. After a save the page returns to the connection list.

`@checkstack/common`: a settings sub-route can name another sub-route as its breadcrumb `parent` (declared before it), so a full-page editor sits below the list it edits.

The docs index now reflects the updated integrations concept page and the settings sub-route `parent` option.
