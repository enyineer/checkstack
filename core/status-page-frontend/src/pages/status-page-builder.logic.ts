import { countLabel, requiredMessage } from "@checkstack/common";
import {
  StatusPageThemeSchema,
  type StatusPageBlock,
} from "@checkstack/status-page-common";
import {
  editorSectionAnchor,
  isDeepEqual,
  type EditorIssue,
} from "@checkstack/ui";
import { slugProblem } from "./status-page-address.logic";

/** Pure rules of the status page builder: its sections, blockers and states. */

export type BuilderSectionId = "blocks" | "page" | "domain" | "email" | "access";

/** `useEditorSections` prefix; also the prefix of the field ids. */
export const BUILDER_PREFIX = "status-page";

export const BUILDER_FIELD_IDS = {
  title: `${BUILDER_PREFIX}-title`,
  slug: `${BUILDER_PREFIX}-slug`,
  visibility: `${BUILDER_PREFIX}-visibility`,
  brandColor: `${BUILDER_PREFIX}-brand-color`,
  logoUrl: `${BUILDER_PREFIX}-logo-url`,
  environments: `${BUILDER_PREFIX}-environments`,
} as const;

/** DOM id of one block's card, so a problem can lead to it. */
export const blockAnchor = ({ blockId }: { blockId: string }) => `block-${blockId}`;

/**
 * The sections, in page order: first what somebody comes here to edit. The
 * domain and the emails need the publication rule.
 */
export function builderSections({
  canPublish,
}: {
  canPublish: boolean;
}): ReadonlyArray<{ id: BuilderSectionId; title: string }> {
  return [
    { id: "blocks", title: "Blocks" },
    { id: "page", title: "Page" },
    ...(canPublish
      ? ([
          { id: "domain", title: "Custom domain" },
          { id: "email", title: "Email updates" },
        ] as const)
      : []),
    { id: "access", title: "Access" },
  ];
}

/** What blocks saving, in page order. */
export function builderIssues({
  title,
  slug,
  logoUrl,
  blockNames,
  invalidBlockIds,
  serverMessages,
}: {
  title: string;
  slug: string;
  logoUrl: string;
  /** What each block is called on this page, by id. */
  blockNames: ReadonlyMap<string, string>;
  invalidBlockIds: readonly string[];
  /** Problems the server reported that belong to no block. */
  serverMessages: readonly string[];
}): EditorIssue<BuilderSectionId>[] {
  const problems: Array<{ anchor: string; message: string | undefined }> = [
    {
      anchor: BUILDER_FIELD_IDS.title,
      message: title.trim() === "" ? requiredMessage({ field: "title" }) : undefined,
    },
    { anchor: BUILDER_FIELD_IDS.slug, message: slugProblem({ slug }) },
    {
      anchor: BUILDER_FIELD_IDS.logoUrl,
      message:
        logoUrl.trim() === "" ||
        StatusPageThemeSchema.shape.logoUrl.safeParse(logoUrl.trim()).success
          ? undefined
          : "Enter a web address that starts with https://.",
    },
  ];
  return [
    ...invalidBlockIds.map((blockId) => ({
      section: "blocks" as const,
      anchor: blockAnchor({ blockId }),
      message: `Fix the settings of ${blockNames.get(blockId) ?? "a block"}.`,
    })),
    ...serverMessages.map((message) => ({
      section: "blocks" as const,
      anchor: editorSectionAnchor({ prefix: BUILDER_PREFIX, section: "blocks" }),
      message,
    })),
    ...problems.flatMap(({ anchor, message }) =>
      message === undefined ? [] : [{ section: "page" as const, anchor, message }],
    ),
  ];
}

/**
 * Where the page stands for its visitors. Only the blocks wait for "Publish";
 * everything else is live as soon as it is saved.
 */
export type PublicationState = "draft" | "published" | "changed";

export function publicationState({
  published,
  blocks,
  publishedBlocks,
}: {
  published: boolean;
  /** The blocks as they are in the editor now. */
  blocks: readonly StatusPageBlock[];
  publishedBlocks: readonly StatusPageBlock[] | null;
}): PublicationState {
  if (!published) return "draft";
  return isDeepEqual(blocks, publishedBlocks ?? []) ? "published" : "changed";
}

export const PUBLICATION_WORD: Readonly<Record<PublicationState, string>> = {
  draft: "Draft",
  published: "Published",
  changed: "Changes not published",
};

/** What Save and Publish are about to do, for the save bar. */
export function saveSummary({
  dirty,
  state,
  canPublish,
}: {
  dirty: boolean;
  state: PublicationState;
  canPublish: boolean;
}): string {
  if (dirty) {
    return state === "draft"
      ? "Saves your changes. Nobody sees the page until it is published."
      : state === "changed"
        ? "Saves your changes. The blocks change for visitors when you publish."
        : "Saves your changes. Visitors see them at once.";
  }
  if (state === "published") return "Visitors see this page.";
  const what =
    state === "draft"
      ? "Visitors cannot open this page yet."
      : "Visitors still see the blocks you published last.";
  return canPublish
    ? what
    : `${what} Somebody with the permission "Publish status pages" can publish it.`;
}

/** One line for the collapsed blocks section. */
export const blocksSummary = ({ count }: { count: number }) =>
  count === 0 ? "No blocks yet" : countLabel({ count, singular: "block" });
