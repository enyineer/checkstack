import { editorSectionAnchor, type EditorIssue } from "@checkstack/ui";
import { resolveRoute, countLabel, requiredMessage } from "@checkstack/common";
import {
  StatusPageSlugSchema,
  statusPublicRoutes,
} from "@checkstack/status-page-common";

/**
 * Pure rules of the "New status page" editor (`StatusPageCreatePage`): the
 * sections, the blockers Save reports and the public address preview. The
 * page only collects what `createStatusPage` takes; everything else (widgets,
 * visibility, branding, publishing) is set in the builder it lands in.
 */

export type CreateSectionId = "basics" | "environments" | "ownership";

export const CREATE_SECTIONS = [
  { id: "basics", title: "Basics" },
  { id: "environments", title: "Environments" },
  { id: "ownership", title: "Ownership" },
] as const satisfies ReadonlyArray<{ id: CreateSectionId; title: string }>;

/** `useEditorSections` prefix; also the prefix of every field id. */
export const CREATE_PREFIX = "status-page-create";

/** DOM ids of the fields, so a blocker's jump focuses the right input. */
export const CREATE_FIELD_IDS = {
  title: `${CREATE_PREFIX}-title`,
  slug: `${CREATE_PREFIX}-slug`,
  environments: `${CREATE_PREFIX}-environments`,
} as const;

export interface StatusPageCreateDraft {
  title: string;
  slug: string;
  publishedEnvironmentIds: string[];
  teamId: string | null;
}

export const EMPTY_CREATE_DRAFT: StatusPageCreateDraft = {
  title: "",
  slug: "",
  publishedEnvironmentIds: [],
  teamId: null,
};

/**
 * What blocks creating the page, in page order. `requireTeam` is true when
 * the caller lacks the global manage rule: a page created without an owning
 * team would be one they cannot edit afterwards (the server refuses it too).
 */
export function createIssues({
  draft,
  requireTeam,
}: {
  draft: StatusPageCreateDraft;
  requireTeam: boolean;
}): EditorIssue<CreateSectionId>[] {
  const issues: EditorIssue<CreateSectionId>[] = [];
  if (draft.title.trim() === "") {
    issues.push({
      section: "basics",
      anchor: CREATE_FIELD_IDS.title,
      message: requiredMessage({ field: "title" }),
    });
  }
  if (draft.slug.trim() === "") {
    issues.push({
      section: "basics",
      anchor: CREATE_FIELD_IDS.slug,
      message: requiredMessage({ field: "address" }),
    });
  } else if (!StatusPageSlugSchema.safeParse(draft.slug).success) {
    issues.push({
      section: "basics",
      anchor: CREATE_FIELD_IDS.slug,
      message: "Use lowercase letters, numbers and dashes in the address.",
    });
  }
  if (requireTeam && !draft.teamId) {
    issues.push({
      section: "ownership",
      anchor: editorSectionAnchor({ prefix: CREATE_PREFIX, section: "ownership" }),
      message: requiredMessage({ field: "owning team", verb: "choose" }),
    });
  }
  return issues;
}

/** The path the page will be served at once published (`/statuspage/view/<slug>`). */
export function publicPathFor({ slug }: { slug: string }): string {
  return resolveRoute(statusPublicRoutes.routes.page, {
    slug: slug.trim() === "" ? "your-address" : slug,
  });
}

/** One-line summary of the environments section. */
export function environmentsSummary({ count }: { count: number }): string {
  if (count === 0) return "All environments";
  return countLabel({ count, singular: "environment" });
}

/** The `createStatusPage` input for a draft (only fields the caller set). */
export function createPayload({ draft }: { draft: StatusPageCreateDraft }): {
  title: string;
  slug: string;
  teamId?: string;
  publishedEnvironmentIds?: string[];
} {
  return {
    title: draft.title.trim(),
    slug: draft.slug.trim(),
    ...(draft.teamId ? { teamId: draft.teamId } : {}),
    ...(draft.publishedEnvironmentIds.length > 0
      ? { publishedEnvironmentIds: draft.publishedEnvironmentIds }
      : {}),
  };
}
