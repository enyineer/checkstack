---
"@checkstack/notification-frontend": major
---

Subject kinds and subscription sub-controls are contributed through slots instead of module-scope registries.

BREAKING CHANGES:
- `registerSubjectKind` and `getSubjectKindRenderer` are removed. Contribute `ext.metadata(SubjectKindSlot, { id, metadata: { kind, label, icon } })`.
- `registerSubscriptionSubControls` and `getSubscriptionSubControls` are removed. Contribute `ext.metadata(SubscriptionSubControlsSlot, { id, metadata: subscriptionSubControls({ spec, component }) })`.
