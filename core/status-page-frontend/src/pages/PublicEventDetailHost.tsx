import React, { useEffect, useState } from "react";
import { FileQuestion } from "lucide-react";
import { EmptyState, linkClass, cn } from "@checkstack/ui";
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
import { PublicLoading } from "../public-kit/detail";
import { useLoadRendererRemotes } from "../remote-renderers";

/**
 * Loads the lean public remotes the page this item belongs to needs, and
 * reports when they are done.
 *
 * The detail page of an item is contributed by the plugin that owns the item
 * kind, from the same public remote that renders the widget linking to it. The
 * lean public bundle loads no plugin up front, so before a filler can exist the
 * remotes have to be loaded; which remotes is exactly what the published page
 * says (`rendererRemotes`). A tree that already has its plugins (the admin app)
 * resolves immediately because the loader defaults to a no-op.
 */
function useDetailRemotesReady({ slug }: { slug: string }): boolean {
  const client = usePluginClient(StatusPageApi);
  const loadRendererRemotes = useLoadRendererRemotes();
  const read = client.getPublishedStatusPage.useGatedQuery({ slug });
  const remotes = readyData(read)?.rendererRemotes;
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!remotes) return;
    let active = true;
    void Promise.resolve(loadRendererRemotes(remotes)).finally(() => {
      if (active) setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [remotes, loadRendererRemotes]);

  // A page that could not be read (error, denied) or that needs no remote has
  // nothing to wait for; the not-found state then speaks.
  return loaded || (read.state !== "loading" && !remotes);
}

/**
 * The public detail page for `kind`: the filler the owning plugin contributed
 * (after its public remote loaded), else a neutral "not found" (never a blank
 * page). status-page names no kind and renders none itself.
 */
export const PublicEventDetailHost: React.FC<
  PublicEventDetailContext & { kind: string }
> = ({ kind, ...context }) => {
  const extensions = useSlotExtensions(PublicEventDetailSlot);
  const ready = useDetailRemotesReady({ slug: context.slug });
  const filler = pickPublicEventDetail({ contributed: extensions, kind });
  if (filler) return <ExtensionComponent extension={filler} context={context} />;
  if (!ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <PublicLoading />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <a href={context.backHref} className={cn(linkClass, "text-sm")}>
        Back
      </a>
      <EmptyState
        icon={<FileQuestion className="h-12 w-12" />}
        title="Not found"
        description="This item does not exist or is not shown on this status page."
      />
    </div>
  );
};
