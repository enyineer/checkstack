/**
 * The PUBLIC KIT: the presentation and mention primitives a plugin that
 * contributes a status-page widget renderer or a public detail page builds
 * with (`@checkstack/status-page-frontend/public-kit`).
 *
 * It is a separate entry from the plugin's own `index.tsx` on purpose: the
 * contributing plugin's lean public remote imports ONLY this, so the remote
 * never pulls in the status-page admin routes (builder, list, scope editor).
 * Everything here is prop-driven and free of router imports.
 */
export {
  MaybeLink,
  Section,
  ActiveEventCard,
  PastHeader,
  PastRow,
  EventHeading,
  AffectedSystems,
} from "./Section";
export {
  UpdatesTimeline,
  type PublicUpdate,
  type StatusChangePresenter,
} from "./UpdatesTimeline";
export { formatAt, formatAtRange, shortDate, utcDay } from "./format-at";
export {
  // Kept under its published name: other plugins' detail pages import `BackLink`.
  PublicBackLink as BackLink,
  DetailShell,
  DetailHeading,
  Description,
  LoadingShell,
  ErrorShell,
  NotFoundShell,
  useDocumentTitle,
  type DetailPageRef,
} from "./detail";
export {
  PublicMessage,
  PublicShell,
  PublicSkeleton,
  PublicUnavailable,
  type PublicPageIdentity,
  type PublicShellProps,
} from "./PublicShell";
export {
  PUBLIC_STATUS_WORD,
  PublicStatusGlyph,
  PublicStatusPill,
  publicStatusStyle,
} from "./public-status";
export { usePublicMentions } from "./use-public-mentions";
export { buildInAppDetailHref } from "./public-detail-href";
