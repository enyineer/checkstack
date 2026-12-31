---
"@checkstack/embed-common": minor
"@checkstack/embed-backend": minor
"@checkstack/backstage-common": minor
---

Add the frozen Backstage preview interface (phase P1-freeze).

- `@checkstack/embed-common`: a new platform package owning the versioned widget layout vocabulary (zod), the widget declaration and DTO envelope, and the `listWidgets` / `resolveWidgetData` / `resolveEntityLinks` read procedures. The widget layout JSON Schema and its sha256 are generated into `core/embed-common/generated/` (`bun run generate:embed-schema`).
- `@checkstack/embed-backend`: a new platform package, a compiling skeleton that registers nothing yet; it exports the widget extension point.
- `@checkstack/backstage-common`: a new domain package with the Backstage annotations, the entity-ref and source-ref formats and parsers, the OAuth DCR registration constants, the import provider config schema and the link provenance plus ignore-list types.
