import { createClientDefinition, proc } from "@checkstack/common";
import {
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import { authAccess } from "@checkstack/auth-common";
import { z } from "zod";

import { backstageEntityRefSchema, checkstackSystemIdSchema } from "./entity-ref";
import { linkLocationSchema } from "./link-source";
import { pluginMetadata } from "./plugin-metadata";
import {
  entityLinkClaimSchema,
  linkReviewSchema,
} from "./review";
import {
  backstageIdentityMatchMethodSchema,
  directoryMatchSchema,
  identityMappingConfirmResultSchema,
  identityMappingPreviewSchema,
} from "./identity";
import { teamSyncApplyResultSchema, teamSyncPreviewIdSchema, teamSyncPreviewSchema } from "./team-sync";
import { backstageImportPlanSchema } from "./import-provider";

/**
 * The Backstage glue contract on the Checkstack side: reporting an annotation
 * link, reviewing the links a system manager sees, and rejecting (ignoring) or
 * restoring a claim. The frozen `embed.resolveEntityLinks` is served by the
 * embed platform from the links this contract stores.
 */

export const backstageContract = {
  /**
   * Report an annotation link the Backstage backend read from a catalog entity
   * (`checkstack.dev/system-id`). Idempotent: reporting the same pair twice
   * refreshes the location. A link on the ignore list stays ignored.
   */
  reportEntityLink: proc({
    userType: "service",
    access: [],
    operationType: "mutation",
    docs: {
      summary: "Report a component-to-system annotation link from a Backstage catalog.",
    },
  })
    .input(
      z.object({
        entityRef: backstageEntityRefSchema,
        systemId: checkstackSystemIdSchema,
        location: linkLocationSchema,
      }),
    )
    .output(z.object({ stored: z.boolean() })),

  /**
   * The link review for the caller: annotation claims, suggestions and the
   * ignore list, all scoped to the systems the caller may read (the contract's
   * `listFilter` mode). Suggestions are never applied automatically.
   */
  listLinkReview: proc({
    userType: "user",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "listFilter" },
    docs: {
      summary: "List the component-to-system links a Backstage system manager reviews.",
    },
    ai: {
      label: "List link review",
      effect: "read",
      description:
        "List the Backstage component-to-system links the caller reviews: annotation claims, name/repo-URL suggestions, and the rejected list. Suggestions are never applied automatically. Find a system id with {{tool:catalog.listSystems}}.",
    },
  }).output(linkReviewSchema),

  /**
   * Reject an annotation link. Persisted and audited: the link is recorded on
   * the rejected list, checked before an annotation link is re-applied, so a
   * rejected claim does not silently re-appear. Gated on MANAGE of the system
   * the claim names.
   */
  rejectEntityLink: proc({
    userType: "user",
    access: [catalogAccess.system.manage],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "manage",
      idParam: "systemId",
    },
    docs: {
      summary: "Reject a component-to-system annotation link.",
    },
    ai: {
      label: "Reject a Backstage link",
      effect: "mutate",
      description:
        "Reject a Backstage annotation link, adding it to the persisted rejected list so it is not re-applied. Find the entity ref and system id with {{tool:backstage.listLinkReview}}.",
      preview: { summary: 'Reject the link from "{input.entityRef}" to system "{input.systemId}".' },
    },
  })
    .input(
      z.object({
        entityRef: backstageEntityRefSchema,
        systemId: checkstackSystemIdSchema,
        reason: z.string().min(1).max(2000).optional(),
      }),
    )
    .output(z.object({ ignored: z.boolean() })),

  /** Restore a rejected link: remove it from the ignore list. */
  restoreEntityLink: proc({
    userType: "user",
    access: [catalogAccess.system.manage],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "manage",
      idParam: "systemId",
    },
    docs: {
      summary: "Restore a rejected component-to-system link.",
    },
    ai: {
      label: "Restore a Backstage link",
      effect: "mutate",
      description:
        "Restore a previously rejected Backstage link, removing it from the rejected list. Find it in {{tool:backstage.listLinkReview}} under the rejected links.",
      preview: { summary: 'Restore the link from "{input.entityRef}" to system "{input.systemId}".' },
    },
  })
    .input(
      z.object({
        entityRef: backstageEntityRefSchema,
        systemId: checkstackSystemIdSchema,
      }),
    )
    .output(z.object({ restored: z.boolean() })),

  /**
   * Apply a suggested link explicitly: record it as a confirmed annotation-like
   * link (a manager vouched for it). Never applied automatically.
   */
  acceptSuggestedLink: proc({
    userType: "user",
    access: [catalogAccess.system.manage],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "manage",
      idParam: "systemId",
    },
    docs: {
      summary: "Accept a suggested component-to-system link.",
    },
    ai: {
      label: "Accept suggested link",
      effect: "mutate",
      description:
        "Accept a suggested Backstage link, recording it as a confirmed link. Find suggestions with {{tool:backstage.listLinkReview}}.",
      preview: { summary: 'Link "{input.entityRef}" to system "{input.systemId}".' },
    },
  })
    .input(
      z.object({
        entityRef: backstageEntityRefSchema,
        systemId: checkstackSystemIdSchema,
        location: linkLocationSchema,
      }),
    )
    .output(entityLinkClaimSchema),

  /** A read used by the review view tests: one claim's shape. */
  getLinkReviewEntry: proc({
    userType: "user",
    access: [catalogAccess.system.read],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "read",
      idParam: "systemId",
    },
    docs: { summary: "Get one component-to-system link claim." },
    ai: {
      label: "Get link review entry",
      effect: "read",
      description: "Get one Backstage component-to-system link claim by entity ref and system id.",
    },
  })
    .input(
      z.object({
        entityRef: backstageEntityRefSchema,
        systemId: checkstackSystemIdSchema,
      }),
    )
    .output(entityLinkClaimSchema.nullable()),

  /**
   * The Backstage import providers on this instance (id + readable name +
   * catalog URL), so an admin picks one before previewing a team sync or an
   * identity mapping. A Backstage-only view of `gitops.listProviders`.
   */
  listImportProviders: proc({
    userType: "user",
    access: [authAccess.teams.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "List the Backstage import providers on this instance.",
      description:
        "The providers of type `backstage`, with a readable name (the configured provider name, else the catalog host) and the catalog URL, for the setup page (team sync, identity mapping, import preview).",
    },
    ai: {
      label: "List import providers",
      effect: "read",
      description:
        "List the Backstage import providers on this instance (id, name and catalog URL), to pass to {{tool:backstage.previewTeamSync}}, {{tool:backstage.previewIdentityMapping}} or {{tool:gitops.previewProviderSync}}.",
    },
  }).output(
    z.array(
      z.object({
        id: z.string(),
        /** A name admins read, e.g. "Backstage (production)". */
        name: z.string().max(200),
        target: z.string().max(2000),
      }),
    ),
  ),

  /**
   * Preview a Backstage catalog import (plan v2, decision 3): read the catalog
   * and return what a sync would create, update and orphan, without writing
   * anything. Reads the provider's source as a service, so an admin does not
   * need the GitOps provider rule.
   *
   * This is a DELIBERATE, documented privilege widening: the Backstage setup
   * page is already admin-gated (`authAccess.teams.manage`) and the preview is
   * read-only (it never writes), so requiring `gitops.provider.read` as well
   * would only couple the Backstage setup to the GitOps admin rule. A team
   * admin can read the catalog a Backstage provider points at; they cannot
   * change it. See the integration docs.
   */
  previewImport: proc({
    userType: "user",
    access: [authAccess.teams.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Preview a Backstage catalog import (dry run).",
      description:
        "Reads a Backstage import provider's catalog and returns what a sync would create, update and orphan, with a per-entry deep link. Nothing is written.",
    },
    ai: {
      label: "Preview import",
      effect: "read",
      description:
        "Preview the Backstage catalog import for a provider: what a sync would create, update and orphan, with a per-entry deep link. Find the provider id with {{tool:backstage.listImportProviders}}. Nothing is written; a real sync is {{tool:gitops.triggerSync}}.",
    },
  })
    .input(z.object({ providerId: z.string().min(1).max(255) }))
    .output(
      z.object({
        ok: z.boolean(),
        plan: backstageImportPlanSchema.nullable(),
        error: z.string().nullable(),
      }),
    ),

  /**
   * Preview the Backstage owner-group to Checkstack team sync (plan v2,
   * decision 3): read the catalog groups and the managed teams and return the
   * create/update/add/remove plan without writing anything. A member a person
   * added by hand is never planned for removal.
   */
  previewTeamSync: proc({
    userType: "user",
    access: [authAccess.teams.manage],
    instanceAccess: { by: "global" },
    // A mutation only so an on-demand dry run is not a cacheable query.
    operationType: "mutation",
    docs: {
      summary: "Preview the Backstage group to Checkstack team sync (dry run).",
      description:
        "Reads the Backstage owner groups of an import provider and the Checkstack teams the import manages, and returns what a sync would create, update, add and remove. Nothing is written.",
    },
    ai: {
      label: "Preview team sync",
      effect: "read",
      description:
        "Preview the team sync for a Backstage import provider: what a sync would create, update, add and remove, with the members it could not resolve. Find the provider id with {{tool:gitops.listProviders}} (type backstage). Nothing is written; apply exactly this plan by passing its previewId to {{tool:backstage.applyTeamSync}}.",
    },
  })
    .input(z.object({ providerId: z.string().min(1).max(255) }))
    .output(teamSyncPreviewSchema),

  /**
   * Apply the Backstage group to Checkstack team sync the caller previewed.
   * `previewId` names that preview: the server plans again and refuses
   * (CONFLICT, nothing written) when the plan is another one by now, or when
   * the preview was of another provider. Creates the planned
   * teams, adds the planned members and removes only the members the import
   * itself added; a manually added member is never removed. Audited.
   */
  applyTeamSync: proc({
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.teams.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Apply the Backstage group to Checkstack team sync.",
      description:
        "Creates the teams the import manages and keeps their membership in step. A member a person added by hand is never removed; only members the import added. Needs the previewId of previewTeamSync and answers CONFLICT, without changing anything, when the plan has changed since that preview.",
    },
    ai: {
      label: "Apply team sync",
      effect: "destructive",
      names: {
        previewId: { internal: true },
      },
      description:
        "Apply the Backstage team sync for a provider: create the teams and add/remove the members a sync would. It never removes a manually added member. Preview the plan first with {{tool:backstage.previewTeamSync}}, confirm it, and pass its previewId. When the plan has changed since, nothing is applied: preview again.",
      preview: {
        summary: "Sync Checkstack teams from the Backstage import provider {input.providerId}.",
      },
    },
  })
    .input(
      z.object({
        providerId: z.string().min(1).max(255),
        previewId: teamSyncPreviewIdSchema.describe(
          "The previewId of the confirmed plan, from backstage.previewTeamSync.",
        ),
      }),
    )
    .output(teamSyncApplyResultSchema),

  /**
   * The directory-key mapping dry run (plan v2, decision 10): match Backstage
   * users to Checkstack accounts by a stable directory key on each side. A key
   * present exactly once on each side matches; one present more than once is
   * ambiguous and NEVER links. Nothing is written.
   */
  previewIdentityMapping: proc({
    userType: "user",
    access: [authAccess.users.manage],
    instanceAccess: { by: "global" },
    // A mutation only so an on-demand dry run is not a cacheable query.
    operationType: "mutation",
    docs: {
      summary: "Preview the Backstage to Checkstack directory-key identity mapping (dry run).",
      description:
        "Reads a Backstage catalog annotation and a Checkstack sign-in provider's account id and returns how many users match, how many are ambiguous and how many have no account. An ambiguous key never links.",
    },
    ai: {
      label: "Preview identity mapping",
      effect: "read",
      description:
        "Preview the identity mapping for a Backstage import provider: pass method `directory` (a Backstage user annotation and a Checkstack sign-in provider's account id) or `same-idp` (both sides share the sign-in provider). Returns the counts (matched, no account, ambiguous) plus the matches. An ambiguous key never links. Nothing is written; confirm with {{tool:backstage.confirmIdentityMapping}}.",
    },
  })
    .input(
      z.object({
        providerId: z.string().min(1).max(255),
        /**
         * The match method: `directory` (a key the admin picks on each side) or
         * `same-idp` (the shared sign-in provider's subject). Defaults to
         * `directory`.
         */
        method: backstageIdentityMatchMethodSchema.default("directory"),
        /** The Backstage User annotation key, e.g. `backstage.io/ldap-dn`. */
        backstageKey: z.string().min(1).max(2000),
        /** The Checkstack sign-in provider id whose account id is matched, e.g. `ldap`. */
        checkstackProvider: z.string().min(1).max(128),
      }),
    )
    .output(identityMappingPreviewSchema),

  /**
   * Confirm a set of directory-key matches: store each as a vouched (admin
   * mapped) personal identity in the same store a proven sign-in uses, and
   * write one identity audit entry per link. A match whose address already
   * belongs to another user is skipped.
   */
  confirmIdentityMapping: proc({
    userType: "user",
    interactiveOnly: true,
    access: [authAccess.users.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Confirm Backstage to Checkstack identity matches (bulk).",
      description:
        "Stores each confirmed match as an admin-mapped (vouched) link in the personal-identity store and writes an identity audit entry per link. It is not proof by the person: the label is 'Linked by an admin'. Preview first with previewIdentityMapping.",
    },
    ai: {
      label: "Confirm identity mapping",
      effect: "mutate",
      description:
        "Confirm Backstage to Checkstack identity matches in bulk: store each as an admin-mapped (vouched) link and audit it. It is not proof by the person. Get the matches from {{tool:backstage.previewIdentityMapping}} and confirm before applying.",
      preview: {
        summary: "Link {input.matches.length} Backstage users to Checkstack accounts.",
      },
    },
  })
    .input(
      z.object({
        providerId: z.string().min(1).max(255),
        /**
         * The method that produced the matches; it labels the stored link
         * ("matched by a directory key" vs "matched by the same sign-in
         * provider"). Defaults to `directory`.
         */
        method: backstageIdentityMatchMethodSchema.default("directory"),
        /**
         * The Backstage user annotation key and the Checkstack sign-in provider
         * the matches came from. The handler RE-RUNS the plan and drops any
         * match it does not find, so "ambiguous never links" holds at write
         * time and not only in the preview.
         */
        backstageKey: z.string().min(1).max(2000),
        checkstackProvider: z.string().min(1).max(128),
        matches: z.array(directoryMatchSchema).min(1).max(1000),
      }),
    )
    .output(identityMappingConfirmResultSchema),
};

/** Client definition for type-safe `usePluginClient` usage. */
export const BackstageApi = createClientDefinition({ plugin: pluginMetadata, contract: backstageContract });
