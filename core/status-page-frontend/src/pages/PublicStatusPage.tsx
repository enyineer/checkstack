import React from "react";
import { useParams } from "react-router";
import {
  EmptyState,
  Panel,
  cn,
  formatRelativeTime,
  useDocumentStatusIcon,
  useNow,
  usePerformance,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  StatusPageApi,
  hasBannerBlock,
  publicStatusToKind,
  type BuildDetailHref,
  type OverallStatus,
  type OverallStatusSummary,
} from "@checkstack/status-page-common";
import { BlockRenderer, useStatusWidgetRenderers } from "../renderers";
import { useRendererRemotesReady } from "../renderer-remotes-ready";
import { useDocumentTitle } from "../public-kit/detail";
import { PublicStatusGlyph, publicStatusStyle } from "../public-kit/public-status";
import {
  PublicMessage,
  PublicShell,
  PublicSkeleton,
  PublicSignIn,
  PublicUnavailable,
  isPageClosed,
} from "../public-kit/PublicShell";
import { usePublicMentions } from "../public-kit/use-public-mentions";
import { buildInAppDetailHref } from "../public-kit/public-detail-href";
import { MailLinkNotice, useMailLink } from "../components/public/MailLinkNotice";
import { SubscribeSection } from "../components/public/SubscribeSection";

/**
 * How often the public page re-fetches its published snapshot so the
 * "Updated" timestamp stays honest while a visitor watches during an incident.
 * Bounded (not aggressive) because the page is publicly cacheable.
 */
const PUBLIC_REFRESH_INTERVAL_MS = 60_000;

/**
 * Live favicon for the public page: the Checkstack mark carrying the page's
 * overall status glyph (degraded / down / maintenance). Only mounted when the
 * page has no custom logo, so a branded page keeps its own favicon.
 */
function PublicStatusFavicon({ status }: { status: OverallStatus }) {
  useDocumentStatusIcon({ status: publicStatusToKind({ status }) });
  return null;
}

/**
 * The page-wide status at the very top. Reads the resolver-derived
 * {@link OverallStatusSummary} (worst status wins over the page's blocks), so
 * the summary always matches the blocks below it.
 */
const OverallStatusBanner: React.FC<{ summary: OverallStatusSummary }> = ({ summary }) => (
  <Panel
    role="status"
    padding="none"
    className="mb-5 flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-6 sm:py-5"
  >
    <PublicStatusGlyph status={summary.status} size={16} />
    <span
      className={cn(
        "min-w-0 text-xl font-semibold leading-tight sm:text-2xl",
        publicStatusStyle({ status: summary.status }).text,
      )}
    >
      {summary.label}
    </span>
  </Panel>
);

/** How often "x minutes ago" is written anew between two reads of the page. */
const FRESHNESS_TICK_MS = 15_000;

/**
 * How old the shown state is, in words that keep moving. The dot pulses once
 * after every successful read of the page, and stays still on slow devices.
 */
const FreshnessLine: React.FC<{
  generatedAt: string | Date;
  dataUpdatedAt: number;
}> = ({ generatedAt, dataUpdatedAt }) => {
  const { isLowPower } = usePerformance();
  const now = useNow({ intervalMs: FRESHNESS_TICK_MS });
  return (
    <p className="text-xs text-muted-foreground">
      <span className="whitespace-nowrap">
        <span
          // A new key per read restarts the pulse.
          key={dataUpdatedAt}
          aria-hidden
          className={cn(
            "mr-1.5 inline-block size-1.5 rounded-sm bg-muted-foreground align-middle",
            !isLowPower && "animate-ping [animation-iteration-count:1]",
          )}
        />
        Updated {formatRelativeTime(generatedAt, { style: "long", now })}.
      </span>{" "}
      <span className="whitespace-nowrap">Refreshes every minute.</span>
    </p>
  );
};

/**
 * The PUBLIC status page view. Renders ENTIRELY from the single
 * `getPublishedStatusPage` response: it makes no other data call, so it can
 * only ever show what the publisher placed on the page. Takes `slug` as a prop
 * so it can be driven by the in-app standalone route (slug from the URL) OR by
 * the separate custom-domain public bundle (slug from `/api/config`).
 */
export const PublicStatusPageView: React.FC<{
  slug: string;
  /** Builds detail-page hrefs for incident/maintenance items; omit to disable. */
  buildDetailHref?: BuildDetailHref;
}> = ({ slug, buildDetailHref }) => {
  const client = usePluginClient(StatusPageApi);
  const renderers = useStatusWidgetRenderers();
  const mailLink = useMailLink();
  // Public: anonymous visitors hold the published-page rule by default, so the
  // gate admits them (an admin revoking it switches public pages off).
  const read = client.getPublishedStatusPage.useGatedQuery(
    { slug },
    { refetchInterval: PUBLIC_REFRESH_INTERVAL_MS },
  );
  const data = readyData(read) ?? undefined;
  const dataUpdatedAt = read.state === "ready" ? read.dataUpdatedAt : 0;

  // Resolve `#` mentions across everything this page renders, in one batched
  // request. Scoped to THIS page: a reference resolves only when the page also
  // publishes the referenced item, so an internal-only incident mentioned in a
  // public update stays plain text.
  const resolveMention = usePublicMentions({
    slug,
    content: data?.blocks,
    buildDetailHref: buildDetailHref ?? null,
  });

  const renderersReady = useRendererRemotesReady({
    remotes: data?.rendererRemotes,
    readAt: dataUpdatedAt,
  });
  useDocumentTitle({ title: data?.title });

  const canSubscribe = data?.emailSubscriptionsEnabled ?? false;
  const notice = mailLink && <MailLinkNotice read={mailLink} canSubscribe={canSubscribe} />;

  if (read.state === "loading") {
    return (
      <PublicShell>
        <PublicSkeleton kind="page" />
      </PublicShell>
    );
  }

  if (isPageClosed(read)) {
    return (
      <PublicShell>
        {notice}
        <PublicSignIn />
      </PublicShell>
    );
  }

  // A page that could not be loaded is never "not found" (nor an all-clear).
  if (read.state === "error") {
    return (
      <PublicShell>
        {notice}
        <PublicUnavailable onRetry={() => void read.refetch()} />
      </PublicShell>
    );
  }

  if (!data) {
    return (
      <PublicShell>
        {notice}
        <PublicMessage title="Status page not found">
          This status page does not exist or is not published.
        </PublicMessage>
      </PublicShell>
    );
  }

  return (
    <PublicShell
      identity={{ title: data.title, theme: data.theme }}
      meta={<FreshnessLine generatedAt={data.generatedAt} dataUpdatedAt={dataUpdatedAt} />}
    >
      {!data.theme.logoUrl && <PublicStatusFavicon status={data.overallStatus.status} />}
      {notice}
      {data.blocks.length === 0 ? (
        // No blocks, no verdict: a page that watches nothing is not "operational".
        <EmptyState title="Nothing here yet" description="This status page has no content yet." />
      ) : (
        <>
          {/* A banner block is the page's overall verdict; never show a second
              one above it. */}
          {!hasBannerBlock({ blocks: data.blocks }) && (
            <OverallStatusBanner summary={data.overallStatus} />
          )}
          <div className="space-y-5">
            {data.blocks.map((block) => (
              <BlockRenderer
                key={block.id}
                block={block}
                renderers={renderers}
                renderersLoading={!renderersReady}
                resolveMention={resolveMention}
                buildDetailHref={buildDetailHref}
              />
            ))}
          </div>
        </>
      )}

      {canSubscribe && (
        <SubscribeSection
          slug={slug}
          systems={data.subscribableSystems}
          availableCategories={data.subscriptionCategories}
          confirmationRequired={data.emailConfirmationRequired}
        />
      )}
    </PublicShell>
  );
};

/**
 * Route wrapper: the in-app standalone route at `/statuspage/view/:slug`. Reads the slug
 * from the URL and renders the shared view.
 */
export const PublicStatusPage: React.FC = () => {
  const { slug = "" } = useParams();
  // Detail linking on the ADMIN origin. The custom-domain bundle passes its own
  // builder (its pages live at the host root); without one here, this page
  // would render item titles and `#` mentions as plain text while the same
  // page on a custom domain linked them.
  return (
    <PublicStatusPageView
      slug={slug}
      buildDetailHref={buildInAppDetailHref({ slug })}
    />
  );
};
