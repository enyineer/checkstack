import React from "react";
import {
  ExtensionComponent,
  readyData,
  useSlotExtensions,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  PublicEventDetailSlot,
  StatusPageApi,
  pickPublicEventDetail,
  type PublicEventDetailContext,
} from "@checkstack/status-page-common";
import { ErrorShell, LoadingShell, NotFoundShell } from "../public-kit/detail";
import { useRendererRemotesReady } from "../renderer-remotes-ready";

/**
 * The public detail page for `kind`: the filler the owning plugin contributed,
 * else a neutral "not found" (never a blank page). status-page names no kind
 * and renders none itself.
 *
 * The filler ships in the same lean public remote that renders the widget
 * linking to it. The lean public bundle loads no plugin up front, so before a
 * filler can exist the remotes the published page names have to be loaded.
 */
export const PublicEventDetailHost: React.FC<
  PublicEventDetailContext & { kind: string }
> = ({ kind, ...context }) => {
  const extensions = useSlotExtensions(PublicEventDetailSlot);
  const client = usePluginClient(StatusPageApi);
  const read = client.getPublishedStatusPage.useGatedQuery({ slug: context.slug });
  const page = readyData(read);
  const ready = useRendererRemotesReady({
    remotes: page?.rendererRemotes,
    readAt: read.state === "ready" ? read.dataUpdatedAt : 0,
  });
  const filler = pickPublicEventDetail({ contributed: extensions, kind });
  if (filler) return <ExtensionComponent extension={filler} context={context} />;
  const at = { slug: context.slug, backHref: context.backHref };
  // Whose page could not be read may well have the item: that is not "not found".
  if (read.state === "error") {
    return <ErrorShell {...at} onRetry={() => void read.refetch()} />;
  }
  if (read.state === "loading" || (page && !ready)) return <LoadingShell {...at} />;
  return <NotFoundShell {...at} />;
};
