import React, { useEffect, useState } from "react";
import { useParams } from "react-router";
import {
  EmptyState,
  QueryErrorState,
  LoadingSpinner,
  Input,
  Button,
  Checkbox,
  Label,
  cn,
  formatRelativeTime,
  useDocumentStatusIcon,
  usePerformance,
  StatusGlyph,
  statusKindStyles,
} from "@checkstack/ui";
import { FileQuestion, Inbox, Mail, CheckCircle2 } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  StatusPageApi,
  defaultSubscriptionCategories,
  type SubscriptionCategoryDescriptor,
  type SubscribableSystem,
  type OverallStatusSummary,
  type OverallStatus,
  publicStatusToKind,
  hasBannerBlock,
  type BuildDetailHref,
} from "@checkstack/status-page-common";
import {
  BlockRenderer,
  useStatusWidgetRenderers,
} from "../renderers";
import { usePublicMentions } from "../public-kit/use-public-mentions";
import { brandColorStyle } from "../utils/brandColorStyle";
import { buildInAppDetailHref } from "../public-kit/public-detail-href";
import { useLoadRendererRemotes } from "../remote-renderers";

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
 * The page-wide overall-status banner shown at the very top of the public page.
 * Reads the resolver-derived {@link OverallStatusSummary} (worst-status-wins
 * over the page's blocks) and renders it with the shared semantic status tokens,
 * so the summary always matches the widgets below it.
 */
const OverallStatusBanner: React.FC<{ summary: OverallStatusSummary }> = ({
  summary,
}) => {
  const kind = publicStatusToKind({ status: summary.status });
  return (
    <div
      role="status"
      className="mb-8 flex items-center gap-4 rounded-lg border border-border bg-surface px-5 py-4 sm:px-6 sm:py-5"
    >
      <StatusGlyph status={kind} size={16} />
      <span
        className={`min-w-0 text-xl font-semibold leading-tight sm:text-2xl ${statusKindStyles[kind].text}`}
      >
        {summary.label}
      </span>
    </div>
  );
};

/**
 * How often the freshness line re-renders so its relative "x ago" wording stays
 * honest between snapshot refetches (the snapshot itself refreshes once a
 * minute). A 10s tick keeps "updated 12s ago" believable without churn.
 */
const FRESHNESS_TICK_MS = 10_000;

/**
 * The "Updated x ago" freshness line. Renders the snapshot's `generatedAt` as
 * RELATIVE time so a visitor reads "updated 12s ago" rather than a static
 * absolute timestamp, and ticks periodically so the wording keeps drifting
 * forward. On each successful refetch (`dataUpdatedAt` changes) a brief pulse
 * on the refresh dot signals the data is live.
 */
const FreshnessLine: React.FC<{
  generatedAt: string | Date;
  dataUpdatedAt: number;
}> = ({ generatedAt, dataUpdatedAt }) => {
  const { isLowPower } = usePerformance();

  // Re-render on a slow tick so the relative string stays current between
  // refetches; the value itself derives from `generatedAt` each render.
  const [, forceTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => forceTick((n) => n + 1), FRESHNESS_TICK_MS);
    return () => clearInterval(id);
  }, []);

  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span
        // Keyed on the fetch timestamp so the pulse animation restarts on every
        // successful refetch, giving a subtle "just refreshed" affordance.
        // Static dot on low-power devices (no infinite ping).
        key={dataUpdatedAt}
        aria-hidden
        className={cn(
          "inline-block size-1.5 rounded-sm bg-muted-foreground",
          !isLowPower && "animate-ping",
        )}
      />
      <span>
        Updated {formatRelativeTime(generatedAt)} - auto-updates every minute
      </span>
    </p>
  );
};

/**
 * Anonymous email-subscription form + double-opt-in / unsubscribe handling. On
 * mount it acts on a `?verify=` / `?unsubscribe=` token in the REAL browser URL
 * (the public bundle's router is in-memory, so query state lives on
 * `location.search`). The subscribe call ALWAYS resolves ok server-side, so the
 * UI never reveals whether an address was already subscribed.
 */
const SubscribeSection: React.FC<{
  slug: string;
  /** Systems this page surfaces, so a visitor can scope to a subset. */
  systems: SubscribableSystem[];
  /** The update categories the page's widgets feed (declared by their plugins). */
  availableCategories: SubscriptionCategoryDescriptor[];
}> = ({ slug, systems, availableCategories }) => {
  const client = usePluginClient(StatusPageApi);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  // Which update kinds to receive. Defaults: incidents + maintenance on, health
  // off - the same defaults the backend applies when none are sent.
  const [categories, setCategories] = useState<string[]>(() =>
    defaultSubscriptionCategories({ available: availableCategories }),
  );
  // "all" (every system the page shows) vs "selected" (a chosen subset).
  const [systemsMode, setSystemsMode] = useState<"all" | "selected">("all");
  const [selectedSystems, setSelectedSystems] = useState<string[]>([]);
  const subscribeMutation = client.subscribeToStatusPage.useMutation();
  const verifyMutation = client.verifyStatusPageSubscription.useMutation();
  const unsubscribeMutation = client.unsubscribeFromStatusPage.useMutation();

  // Act on a verify / unsubscribe token present in the page URL, once.
  useEffect(() => {
    const params = new URLSearchParams(globalThis.location?.search ?? "");
    const verify = params.get("verify");
    const unsubscribe = params.get("unsubscribe");
    if (verify) {
      void verifyMutation
        .mutateAsync({ token: verify })
        .then(() => setNotice("Your subscription is confirmed."))
        .catch(() => setNotice("Your subscription is confirmed."));
    } else if (unsubscribe) {
      void unsubscribeMutation
        .mutateAsync({ token: unsubscribe })
        .then(() => setNotice("You have been unsubscribed."))
        .catch(() => setNotice("You have been unsubscribed."));
    }
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleCategory = (category: string, on: boolean) => {
    setCategories((prev) =>
      on ? [...new Set([...prev, category])] : prev.filter((c) => c !== category),
    );
  };

  const toggleSystem = (id: string, on: boolean) => {
    setSelectedSystems((prev) =>
      on ? [...new Set([...prev, id])] : prev.filter((s) => s !== id),
    );
  };

  const noCategories = availableCategories.length > 0 && categories.length === 0;

  const onSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    // At least one category is required: an empty set would be silently clamped
    // to the defaults server-side, which would surprise a visitor who thinks
    // they opted out. Guard here so intent and outcome always agree.
    if (noCategories) return;
    // Only send systemIds when the visitor chose a specific subset; the backend
    // treats an omitted list (and any unknown ids) as "all systems".
    const systemIds =
      systemsMode === "selected" && selectedSystems.length > 0
        ? selectedSystems
        : undefined;
    try {
      await subscribeMutation.mutateAsync({
        slug,
        email: email.trim(),
        categories,
        ...(systemIds ? { systemIds } : {}),
      });
    } catch {
      // Fall through to the same neutral confirmation (no enumeration).
    }
    setEmail("");
    setNotice(
      "Check your inbox for a confirmation link to finish subscribing.",
    );
  };

  return (
    <section className="mt-10 rounded-lg border border-border bg-surface p-5">
      <div className="mb-3 flex items-center gap-2">
        <Mail className="size-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold">Subscribe to updates</h3>
      </div>
      {notice ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="size-4 text-status-ok" />
          {notice}
        </p>
      ) : (
        <form onSubmit={onSubscribe} className="space-y-5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-label="Email address"
            />
            <Button
              type="submit"
              disabled={subscribeMutation.isPending || noCategories}
              className="sm:shrink-0"
            >
              Subscribe
            </Button>
          </div>

          {/* Which kinds of update to receive. */}
          {availableCategories.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">
              Notify me about
            </legend>
            {availableCategories.map((descriptor) => {
              const category = descriptor.id;
              const id = `subscribe-category-${category}`;
              return (
                <div key={category} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={categories.includes(category)}
                    onCheckedChange={(on) => toggleCategory(category, on)}
                  />
                  <Label htmlFor={id} className="cursor-pointer font-normal">
                    {descriptor.label}
                  </Label>
                </div>
              );
            })}
            {noCategories && (
              <p role="alert" className="text-xs text-destructive">
                Select at least one kind of update.
              </p>
            )}
          </fieldset>
          )}

          {/* Which systems to receive updates for (only when the page has any). */}
          {systems.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">
                Systems
              </legend>
              <div className="flex items-center gap-2">
                <input
                  type="radio"
                  id="subscribe-systems-all"
                  name="subscribe-systems-mode"
                  className="h-4 w-4 accent-link"
                  checked={systemsMode === "all"}
                  onChange={() => setSystemsMode("all")}
                />
                <Label
                  htmlFor="subscribe-systems-all"
                  className="cursor-pointer font-normal"
                >
                  All systems on this page
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="radio"
                  id="subscribe-systems-selected"
                  name="subscribe-systems-mode"
                  className="h-4 w-4 accent-link"
                  checked={systemsMode === "selected"}
                  onChange={() => setSystemsMode("selected")}
                />
                <Label
                  htmlFor="subscribe-systems-selected"
                  className="cursor-pointer font-normal"
                >
                  Only selected systems
                </Label>
              </div>
              {systemsMode === "selected" && (
                <div className="ml-6 mt-1 space-y-2 border-l border-border pl-4">
                  {systems.map((system) => {
                    const id = `subscribe-system-${system.id}`;
                    return (
                      <div key={system.id} className="flex items-center gap-2">
                        <Checkbox
                          id={id}
                          checked={selectedSystems.includes(system.id)}
                          onCheckedChange={(on) => toggleSystem(system.id, on)}
                        />
                        <Label
                          htmlFor={id}
                          className="cursor-pointer truncate font-normal"
                        >
                          {system.name}
                        </Label>
                      </div>
                    );
                  })}
                </div>
              )}
            </fieldset>
          )}
        </form>
      )}
    </section>
  );
};

/**
 * The PUBLIC status page view. Renders ENTIRELY from the single
 * `getPublishedStatusPage` response — it makes no other data call, so it can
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
  const loadRendererRemotes = useLoadRendererRemotes();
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

  // Load any third-party renderer remotes this page needs. No-op in the admin
  // app (renderers already present); the custom-domain bundle loads them, after
  // which the renderer map updates reactively. Built-in widgets need nothing.
  const remotes = data?.rendererRemotes;
  useEffect(() => {
    if (remotes && remotes.length > 0) loadRendererRemotes(remotes);
  }, [remotes, loadRendererRemotes]);

  // Reflect the page name in the browser tab (restored on unmount).
  useEffect(() => {
    if (!data?.title) return;
    const previous = document.title;
    document.title = data.title;
    return () => {
      document.title = previous;
    };
  }, [data?.title]);

  if (read.state === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <LoadingSpinner />
      </div>
    );
  }

  // A page that could not be loaded is never "not found" (nor an all-clear).
  if (read.state === "error") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <QueryErrorState
          error={read.error}
          onRetry={() => void read.refetch()}
          resource="this status page"
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <EmptyState
          icon={<FileQuestion className="h-12 w-12" />}
          title="Status page not found"
          description="This status page does not exist or is not published."
        />
      </div>
    );
  }

  // Per-page brand colour = the page's link colour (links, focus ring). It
  // never repaints `--primary` (ink) or any status colour.
  const style: React.CSSProperties & Record<string, string> = brandColorStyle({
    brandColorHsl: data.theme.brandColorHsl,
  });

  return (
    <div style={style} className="min-h-dvh bg-background text-foreground">
      {/* Brand accent + a soft wash behind the header for depth. */}
      <div className="relative">
        <div className="relative mx-auto w-full max-w-3xl px-4 pb-16 pt-14 sm:px-6">
          <header className="mb-10 flex flex-col items-center gap-4 text-center">
            {data.theme.logoUrl && (
              <img
                src={data.theme.logoUrl}
                alt=""
                className="h-12 max-w-[200px] object-contain"
              />
            )}
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
              {data.title}
            </h1>
            <FreshnessLine
              generatedAt={data.generatedAt}
              dataUpdatedAt={dataUpdatedAt}
            />
          </header>

          {!data.theme.logoUrl && (
            <PublicStatusFavicon status={data.overallStatus.status} />
          )}
          {/* A banner widget is the page's overall verdict; never show a
              second one above it. */}
          {!hasBannerBlock({ blocks: data.blocks }) && (
            <OverallStatusBanner summary={data.overallStatus} />
          )}

          {data.blocks.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-12 w-12" />}
              title="Nothing here yet"
              description="This status page has no content yet."
            />
          ) : (
            <div className="space-y-5">
              {data.blocks.map((block) => (
                <BlockRenderer
                  key={block.id}
                  block={block}
                  renderers={renderers}
                  resolveMention={resolveMention}
                  buildDetailHref={buildDetailHref}
                />
              ))}
            </div>
          )}

          {data.emailSubscriptionsEnabled && (
            <SubscribeSection
              slug={slug}
              systems={data.subscribableSystems ?? []}
              availableCategories={data.subscriptionCategories ?? []}
            />
          )}

          <footer className="mt-16 flex flex-col items-center gap-1 border-t border-border pt-6 text-center text-xs text-muted-foreground">
            <span>
              Powered by{" "}
              <a
                href="https://checkstack.dev"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground hover:text-link hover:underline"
              >
                Checkstack
              </a>
            </span>
          </footer>
        </div>
      </div>
    </div>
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
