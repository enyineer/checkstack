import { pluginMetadata } from "./plugin-metadata";
import { createSlot, type SlotOrdering } from "@checkstack/frontend-api";

/** Context of a {@link PublicEventDetailSlot} filler. */
export interface PublicEventDetailContext {
  /** Slug of the published status page the item is shown on. */
  slug: string;
  /** Id of the item (an incident id, a maintenance id, a third-party item id). */
  id: string;
  /** Where "Back" leads: the status page itself. */
  backHref: string;
  /**
   * Builds the href of a detail page for `{ kind, id }` (a `#` mention of
   * another item on the page), or `undefined` when it has none.
   */
  buildDetailHref: (args: { kind: string; id: string }) => string | undefined;
}

/** Metadata of a {@link PublicEventDetailSlot} filler. */
export interface PublicEventDetailMetadata extends SlotOrdering {
  /**
   * The detail kind the filler renders: the `detailKind` a widget declares on
   * the items it links to, and the `<kind>` segment of the public URL
   * (`/<kind>/<id>`). Lowercase kebab-case, e.g. `incident`.
   */
  kind: string;
}

/**
 * A public detail page for one kind of item a status page widget links to.
 * status-page owns the slot and the generic `/<kind>/<id>` route on both the
 * in-app public page and the custom-domain bundle; the plugin that owns the
 * item kind contributes the page (incident-frontend contributes `incident`,
 * maintenance-frontend `maintenance`). The filler ships in the plugin's lean
 * public remote (the one its backend widget names as `rendererRemote`), so the
 * custom-domain bundle, which loads no plugins, still renders it.
 *
 * Fillers are metadata-only: the page is rendered with the filler's
 * `component`/`load` and receives {@link PublicEventDetailContext}.
 */
export const PublicEventDetailSlot = createSlot<
  PublicEventDetailContext,
  PublicEventDetailMetadata
>({ plugin: pluginMetadata, id: "public-event-detail" });

/** The filler for `kind`: the first contributed one in the slot's order. */
export function pickPublicEventDetail<
  T extends { metadata: PublicEventDetailMetadata },
>({
  contributed,
  kind,
}: {
  contributed: readonly T[];
  kind: string;
}): T | undefined {
  return contributed.find((filler) => filler.metadata.kind === kind);
}

/**
 * The trailing `/<kind>/<id>` of a public path: the whole path on a custom
 * domain (`/incident/abc`), or after the in-app prefix
 * (`/statuspage/view/<slug>/incident/abc`). `null` for the status page itself.
 */
export function publicEventDetailFromPath({
  pathname,
}: {
  pathname: string;
}): { kind: string; id: string } | null {
  const match = pathname.match(
    /^(?:\/[^/]+\/view\/[^/]+)?\/([a-z][a-z0-9-]*)\/([^/]+)\/?$/,
  );
  if (!match) return null;
  return { kind: match[1] ?? "", id: decodeURIComponent(match[2] ?? "") };
}
