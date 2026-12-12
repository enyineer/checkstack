---
title: "Backstage import, teams and identity"
description: "Import Backstage catalog entities as Checkstack systems, sync owner groups to teams, and link Backstage users to Checkstack accounts."
---

This page covers the Checkstack side of the Backstage integration beyond the frozen interface (see [Backstage interface](/checkstack/developer-guide/integrations/backstage-interface/)): the import provider, team sync and identity linking. Everything here is served by `@checkstack/backstage-common` and `@checkstack/backstage-backend`.

## Import a Backstage catalog

Checkstack imports a Backstage catalog through a GitOps provider of type `backstage`. Create one under Settings > GitOps (or with the `gitops.createProvider` tool). Its config is:

| Field | Meaning |
| --- | --- |
| Backstage URL | Base URL of the Backstage catalog API. |
| Catalog service-account token | A read-only token. Stored encrypted, never returned. |
| Namespaces | Only entities in these namespaces may create systems. |
| Kinds | Only entities of these kinds may create systems. |
| Create a team per owner group | Create one Checkstack team per Backstage owner group (default on). |
| Fallback team | Team imported systems go to when per-group teams are off or the group is unknown. |
| Sync every | How often Checkstack reads the catalog. |

An entity creates a system only when it carries the annotation `checkstack.dev/import: "true"` and is inside the namespace and kind allow-list. Checkstack then owns the system and records the link as provenance. Provenance is keyed by a folded, regex-valid entity name derived from `backstage:<namespace>/<kind>/<name>`, so it never collides with a Git-hosted manifest.

A system whose entity disappears is handled like any other provider: it is orphaned for review, or deleted, according to the provider's deletion policy. The provider reads the catalog as a read-only service account; it never writes back to Backstage (the link lives in Checkstack provenance and the Backstage plugin resolves it at render time).

## Sync owner groups to teams

When "Create a team per owner group" is on, Checkstack creates one team per Backstage owner group and keeps the group's membership in step. An admin can turn this off and map each group to an existing team, or send everyone to a fallback team.

The sync is provenance-tracked: a team the import created is marked as managed by the Backstage import. It never removes a member a person added by hand, only members the import itself added. A team the import manages that no group maps to any more is reported as an orphan.

## Link a Backstage user to a Checkstack account

The "Connect Checkstack" OAuth login is the proof. It records a proven link in the same store the personal notification channels use, so Backstage notifications start working without a second step.

Two other ways to link exist, and neither is proof by the person:

- Same identity provider: when both sides sign in through the same IdP, Checkstack can link by the IdP subject (`iss` and `sub`, never email).
- Directory key: an admin maps a stable directory key on each side (for example an LDAP DN or uid annotation in Backstage to a Checkstack directory attribute), with normalization for case and spacing.

Both create an admin-confirmed vouched link, labelled "linked by admin mapping". A directory-key match is a dry run first: it shows how many accounts matched, how many are ambiguous, and how many are unmatched. A key that maps to more than one account on either side is ambiguous and never links. The admin confirms the matches in bulk.

Every link decision is written to an identity audit log (the connect, the vouched mapping, the bulk confirmation and the disconnect).

## Review component links

Settings > Organization > Backstage links lists the components that claim your systems. A claim's source reads as a file ("catalog-info.yaml in acme/payments") with a link to it. To reject a claim, use the "Reject link" action: it is persisted on the rejected list and checked before the annotation is re-applied, so a rejected claim does not silently re-appear. The same word, "Reject link", is used in the UI, the procedure docs and the AI tools.
