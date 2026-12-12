import { createClientDefinition, proc } from "@checkstack/common";
import {
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import { z } from "zod";

import { backstageEntityRefSchema, checkstackSystemIdSchema } from "./entity-ref";
import { pluginMetadata } from "./plugin-metadata";
import {
  entityLinkClaimSchema,
  linkReviewSchema,
} from "./review";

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
        location: z.string().min(1).max(2000),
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
      effect: "read",
      description:
        "List the Backstage component-to-system links the caller reviews: annotation claims, name/repo-URL suggestions, and the ignored list. Suggestions are never applied automatically. Find a system id with {{tool:catalog.listSystems}}.",
    },
  }).output(linkReviewSchema),

  /**
   * Reject (ignore) an annotation link. Persisted and audited: the link is
   * recorded on the ignore list, checked before an annotation link is
   * re-applied, so a rejected claim does not silently re-appear. Gated on
   * MANAGE of the system the claim names.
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
      summary: "Reject (ignore) a component-to-system annotation link.",
    },
    ai: {
      effect: "mutate",
      description:
        "Reject a Backstage annotation link, adding it to the persisted ignore list so it is not re-applied. Find the entity ref and system id with {{tool:backstage.listLinkReview}}.",
      preview: { summary: 'Ignore the link from "{input.entityRef}" to system "{input.systemId}".' },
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
      effect: "mutate",
      description:
        "Restore a previously rejected Backstage link, removing it from the ignore list. Find it in {{tool:backstage.listLinkReview}} under the ignored links.",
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
        location: z.string().min(1).max(2000),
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
};

/** Client definition for type-safe `usePluginClient` usage. */
export const BackstageApi = createClientDefinition(backstageContract, pluginMetadata);
