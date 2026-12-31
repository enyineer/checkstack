---
"@checkstack/backstage-common": major
---

@checkstack/backstage-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `BACKSTAGE_ANNOTATIONS`, `BACKSTAGE_ANNOTATION_IMPORT`, `BACKSTAGE_IDENTITY_LINK_METHODS`, `BACKSTAGE_IMPORT_SECRET_FIELDS`, `BACKSTAGE_OAUTH_AUTHORIZATION_PATH`, `BACKSTAGE_OAUTH_CLIENT_NAME`, `BACKSTAGE_OAUTH_CLIENT_TYPE`, `BACKSTAGE_OAUTH_DCR_REGISTRATION_PATH`, `BACKSTAGE_OAUTH_PKCE_METHOD`, `BACKSTAGE_OAUTH_REDIRECT_PATH`, `BACKSTAGE_OAUTH_REGISTRATION_METHOD`, `BACKSTAGE_OAUTH_SCOPES`, `BACKSTAGE_OAUTH_TOKEN_ENDPOINT_AUTH_METHOD`, `BACKSTAGE_OAUTH_TOKEN_PATH`, `BACKSTAGE_SOURCE_REF_PREFIX`, `BACKSTAGE_STATIC_CLIENT_CONFIG`, `BACKSTAGE_VOUCHED_LABEL`, `BackstageAnnotationName`, `BackstageIdentityLinkMethod`, `BackstageImportSecretField`, `backstageIdentityLinkMethodSchema`, `backstageLinkIgnoreListSchema`, `backstageSystemDisplayName`, `catalogEntitySourceRef`, `identityLinkLabel`, `isAllowedLinkLocation`, `isBackstageImportSecretField`, `isBackstageRefSegment`, `isImportAnnotationEnabled`, `isProvenIdentityLink`, `normalizeDirectoryKey`, `parseBackstageSourceRef`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
