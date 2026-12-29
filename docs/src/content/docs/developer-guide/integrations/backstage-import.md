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
| Provider name | A name admins read in the provider picker, instead of the raw URL. |
| Catalog service-account token | A read-only token. Stored encrypted, never returned. |
| Namespaces | Only entities in these namespaces may create systems. |
| Kinds | Only entities of these kinds may create systems. |
| Group for components without an owner | The Backstage group that counts as the owner when a component names none. |
| Create a team per owner group | Create one Checkstack team per Backstage owner group (default on). |
| Fallback team | Team (chosen by name) that owns imported systems whose owner has no team, and that gets the people of every group when per-group teams are off. |
| Group to team map | One line per Backstage group, each with the Checkstack team chosen by name. Takes precedence over the per-group team and the fallback. |
| Sync every | How often Checkstack reads the catalog. |

An entity creates a system only when it carries the annotation `checkstack.dev/import: "true"` and is inside the namespace and kind allow-list. Checkstack then owns the system and records the link as provenance. A component that merely carries `checkstack.dev/system-id` (no import) is linked by annotation: the Checkstack backend reads the catalog as the import's service account and stores the link, on a schedule and after every catalog sync, so the link exists without anyone opening a browser. A link whose location uses a scheme other than `http:`, `https:` or `mailto:` is refused at write time, so a `javascript:` location never becomes a clickable link.

The system's DISPLAY name is the entity's `metadata.title`, else its `metadata.name` (for example "payments-api"). The stable provenance identity is separate: it is keyed by a folded, regex-valid entity name derived from `backstage:<namespace>/<kind>/<name>`, so it never collides with a Git-hosted manifest. Renaming an entity's title renames the system in place; the import still recognizes the entity by its folded key.

A system whose entity disappears is handled like any other provider: it is listed as **No longer in Git** until someone decides, or deleted, according to the provider's deletion policy. An answer that is not a list of entities, or an entity marked for import that Checkstack cannot read, never counts as a removal: the sync reports it and removes nothing. Changing the Backstage URL asks for the token again. The provider reads the catalog as a read-only service account; it never writes back to Backstage (the link lives in Checkstack provenance and the Backstage plugin resolves it at render time).

A catalog that cannot be read completely (an error, an answer that is no list of entities, an entity without a readable kind and name) fails the sync, and nothing is removed. Texts that are only shown, such as a very long title or description, are cut instead.

Entity refs are compared without regard to case, as Backstage does, and links are stored in lower case. After each complete read, a link whose `checkstack.dev/system-id` annotation is gone is removed. A rejected link stays on the rejected list, and it no longer counts for the widgets on the component's page.

### Preview an import

`backstage.previewImport` reads the provider's catalog and returns what a sync would really create and change, what is already up to date and what is no longer in the catalog, with a one-line summary and a deep link to each catalog entity. It writes nothing. The GitOps procedure `gitops.previewProviderSync` runs any provider type's own preview (the Backstage type contributes this one); a type without a preview reports `supported: false`. A synced system's source link is built from the provider's configured Backstage base URL, so it opens the catalog entity the system was imported from. The preview reads the catalog as a service, so it needs the Backstage admin rule (`authAccess.teams.manage`) but not the GitOps provider rule: this is deliberate, since the setup page is already admin-gated and the preview is read-only.

## Sync owner groups to teams

When "Create a team per owner group" is on, **Apply team sync** creates one team per Backstage owner group and keeps the group's membership in step. Teams are only ever created or changed by that explicit action: a catalog sync never touches teams. Applying is idempotent: a group is bound to one team (the team it created, else an existing team with the same name, which is adopted), and applies are serialized per provider across pods, so repeating or racing an apply never creates a second team. A group's members are the union of its own `spec.members` and the members the catalog derives from each user's `spec.memberOf` (the group's `hasMember` relations), so a catalog that declares membership on its users syncs the same as one that lists members on the group. An admin can turn this off and map each group to an existing team, or send everyone to a fallback team.

The sync is provenance-tracked: a team the import created is marked as managed by the Backstage import. It never removes a member a person added by hand, only members the import itself added. A team the import manages that no group maps to any more is reported as no longer in Backstage.

Earlier builds created a team per owner group on every sync, leaving several same-name teams. One bound team per group is now enforced by a unique index, and migration `0004_dedupe_synced_teams` cleans up what is left. Teams are matched by name (trimmed, case-insensitive) against the names of the teams the import manages. In each name, the oldest team is kept and a newer one is deleted only when nothing refers to it: no members, managers or application memberships, no access grants or owned resources, no team notification channels or follows, no call flow and no escalation target. A duplicate that is in use is kept and the migration logs it with a notice. The binding of a deleted team moves to the kept team, so the next sync adopts it. A team whose name no managed team owns is never touched.

```sql
-- migration 0004 (excerpt): the oldest team of a name is the keeper
row_number() OVER (PARTITION BY lower(btrim("name")) ORDER BY "created_at", "id") AS rn
```

`backstage.previewTeamSync` is the preview: it reads the catalog groups and the managed teams and returns the create, update, add and remove plan with a `previewId`. Each entry names how its target team was chosen (the admin's group-to-team map, an existing team with the group's name, the fallback team, or a new team), and lists the group members it could not resolve to a Checkstack user. `backstage.applyTeamSync` takes that `previewId` and applies exactly the previewed plan; when the catalog or the teams changed since, it refuses and asks for a new preview (create the teams, add and remove the members a sync would); it never removes a manually added member, it reports teams that are no longer in Backstage rather than deleting them, and it returns the unresolved members so the admin sees who has no Checkstack account yet. Every apply writes one identity audit entry (`team-sync-applied`) with the acting admin. Nothing applies the plan on its own. After a catalog sync the `gitops.sync.provider-completed` hook refreshes the component links, removes links whose annotation was withdrawn in Backstage, and gives imported systems without an owner their team (see below), but it never changes a team or its members. Preview and apply again when groups change.

## Who owns an imported system

After every catalog sync, and every five minutes, an imported system that no team owns gets the team of its Backstage owner (`spec.owner`, else the group for components without an owner). The first team that exists counts:

1. The team chosen for the group in the group to team map.
2. The team that **Apply team sync** made or adopted for the group. A group that has none yet waits for it.
3. The fallback team.

A system gets its team once. Change or remove the team in the system's team access afterwards, and the import leaves it that way, also when the owner changes in Backstage. A system without any matching team stays without an owner and is tried again on the next run.

## Link a Backstage user to a Checkstack account

The "Connect Checkstack" OAuth login is the proof. It records a proven link in the same store the personal notification channels use, so Backstage notifications start working without a second step.

Two other ways to link exist, and neither is proof by the person:

- Same SSO (`method: "same-idp"`): when both sides sign in through the same sign-in provider, match by the provider's user id (the subject, never email). Pick the Backstage user key that carries the subject (for example `backstage.io/oidc-sub`) and the Checkstack sign-in provider.
- Directory key (`method: "directory"`): map a stable directory key on each side (for example an LDAP DN or uid annotation in Backstage to a Checkstack sign-in provider's account id), with normalization for case and spacing.

Both create an admin-confirmed link (stored as `vouched`), labeled "Linked by an admin". Both are previewed first: `backstage.previewIdentityMapping` takes the method, the Backstage user key and the Checkstack sign-in provider, and returns the counts an admin reads ("412 matched", "37 without an account", "2 values shared by several people") and the people by account name. A key that maps to more than one account on either side is ambiguous and never links. `backstage.confirmIdentityMapping` confirms the matches in bulk: each match is stored as an active `vouched` identity in the personal-identity store (the Backstage channel), so the link works exactly like a proven one for delivery, and each is written to the identity audit log. The confirm re-runs the plan and drops any match the matcher would call ambiguous, so "ambiguous never links" holds at write time and not only in the preview.

`backstage.applyTeamSync` and `backstage.confirmIdentityMapping` are interactive-only: an admin runs them signed in to Checkstack. A personal access token or a connected app can preview, and gets `403` on these two.

Every link decision is written to an identity audit log (the connect, the vouched mapping, the bulk confirmation and the disconnect). The bulk confirmation uses the existing `auth.getIdentityAuditLog` trail with the actions `channel-identity-vouched` and `channel-identity-disconnected`; a team sync apply uses `team-sync-applied`.

## The admin setup page

The **Setup** tab of **Settings > Organization > Backstage** gathers the three admin surfaces, each gated on the procedure it writes:

- The provider: with one Backstage provider the page uses it; with several you choose it once, by name, for the whole page. Without one, the page leads to the provider form.
- Import preview: what the next sync does, one row per system: New, Changed, Up to date or No longer in Backstage.
- Team sync: preview the plan (the team, who is added and removed, and the people without an account) and apply it. The status of each action is reported inline, one line per section, so results never overlap.
- Identity matching: choose a method (Connect button, Same SSO or Directory key), pick the Backstage user key and the Checkstack sign-in provider, preview the matches and link the accounts. A count chip is neutral at zero and only takes a tone once the count is non-zero.

Every section has an AI tool, so an agent can discover, understand, propose and apply the same change.

## Review component links

The **Links** tab of **Settings > Organization > Backstage** lists the components that claim your systems. A claim's source reads as a file ("catalog-info.yaml in acme/payments") with a link to it. To reject a claim, use the "Reject link" action: it is persisted on the rejected list and checked before the annotation is re-applied, so a rejected claim does not silently re-appear. The same word, "Reject link", is used in the UI, the procedure docs and the AI tools.
