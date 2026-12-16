---
"@checkstack/ui": major
---

Removes `StrategyConfigCard`: notification channels and sign-in methods now use the connector setup pages.

BREAKING CHANGES:
- `StrategyConfigCard` is removed from `@checkstack/ui`. Build connector settings with `ConnectorSetupLayout`, `useConnectorSetup` and `SchemaFormSections` instead.
