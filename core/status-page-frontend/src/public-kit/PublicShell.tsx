import React from "react";
import {
  Button,
  Skeleton,
  StillLoading,
  ThemeProvider,
  cn,
  focusRing,
  linkClass,
  useTheme,
  touchTargetHeight,
} from "@checkstack/ui";
import { isRefusal, useRuntimeConfig, type ReadState } from "@checkstack/frontend-api";
import { signInPathReturningTo } from "@checkstack/auth-common";
import type { StatusPageTheme } from "@checkstack/status-page-common";
import { brandColorStyle } from "../utils/brandColorStyle";

/** Whose status page this is: its published name and look. */
export interface PublicPageIdentity {
  title: string;
  theme: StatusPageTheme;
}

export interface PublicShellProps {
  /** Left out while it is not known yet, or when there is no page at all. */
  identity?: PublicPageIdentity;
  /**
   * The address of the status page itself. Set it on a page BELOW the status
   * page (one incident): the identity is then a small link back instead of the
   * page's own heading.
   */
  homeHref?: string;
  /** A small line under the page's heading ("Updated 2 minutes ago"). */
  meta?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * The one frame of everything a visitor can open without signing in: the
 * status page, a single incident or maintenance, and every state of them
 * (loading, not available, not found). It carries the page's logo, name and
 * brand color, one content width and the footer, so no state looks like a
 * different site. Nothing in here comes from the signed-in app.
 */
export const PublicShell: React.FC<PublicShellProps> = (props) => {
  const mode = props.identity?.theme.mode ?? "auto";
  if (mode === "auto") return <Frame {...props} />;
  return (
    <ThemeProvider forcedTheme={mode}>
      <Frame {...props} />
    </ThemeProvider>
  );
};

const Frame: React.FC<PublicShellProps> = ({ identity, homeHref, meta, children }) => {
  const { resolvedTheme } = useTheme();
  const style: React.CSSProperties & Record<string, string> = brandColorStyle({
    ...(identity?.theme.brandColorHsl === undefined
      ? {}
      : { brandColorHsl: identity.theme.brandColorHsl }),
    theme: resolvedTheme,
  });
  return (
    <div style={style} className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-4 pb-8 pt-10 sm:px-6 sm:pt-14">
        {identity &&
          (homeHref === undefined ? (
            <PageHeader identity={identity} meta={meta} />
          ) : (
            <HomeLink identity={identity} href={homeHref} />
          ))}
        <main className="min-w-0 flex-1">{children}</main>
        <footer className="mt-16 border-t border-border pt-6 text-center text-xs text-muted-foreground">
          Powered by{" "}
          <a
            href="https://checkstack.dev"
            target="_blank"
            rel="noopener noreferrer"
            className={cn("font-medium", linkClass)}
          >
            Checkstack
          </a>
        </footer>
      </div>
    </div>
  );
};

const PageHeader: React.FC<{
  identity: PublicPageIdentity;
  meta?: React.ReactNode;
}> = ({ identity: { title, theme }, meta }) => (
  <header className="mb-8 flex flex-col items-center gap-3 text-center sm:mb-10">
    {theme.logoUrl && (
      <img
        src={theme.logoUrl}
        alt=""
        className="h-12 max-w-[min(200px,100%)] object-contain"
      />
    )}
    <h1 className="max-w-full text-balance text-2xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">
      {title}
    </h1>
    {meta}
  </header>
);

const HomeLink: React.FC<{ identity: PublicPageIdentity; href: string }> = ({
  identity: { title, theme },
  href,
}) => (
  <header className="mb-6">
    {/* ui-kit-allow: raw-link-class the owner's name and logo as the way home, not a text link */}
    <a
      href={href}
      className={cn(
        focusRing,
        touchTargetHeight,
        "inline-flex max-w-full items-center gap-3 rounded-sm text-foreground hover:underline",
      )}
    >
      {theme.logoUrl && (
        <img
          src={theme.logoUrl}
          alt=""
          className="h-8 max-w-[160px] shrink-0 object-contain"
        />
      )}
      <span className="min-w-0 text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">
        {title}
      </span>
    </a>
  </header>
);

/**
 * One plain statement instead of content: a heading, one or two sentences and
 * what the visitor can do. For every state in which there is nothing to show.
 */
export const PublicMessage: React.FC<{
  title: string;
  children?: React.ReactNode;
  /** One button or link. */
  action?: React.ReactNode;
}> = ({ title, children, action }) => (
  <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-12 text-center sm:py-20">
    <h1 className="text-balance text-xl font-semibold">{title}</h1>
    {children && <p className="text-pretty text-sm text-muted-foreground">{children}</p>}
    {action && <div className="pt-3">{action}</div>}
  </div>
);

/**
 * A read that failed on a public page, whatever the reason: one neutral
 * sentence and "Try again". Never the raw text, and never "not found", which
 * would be a different statement.
 */
export const PublicUnavailable: React.FC<{ onRetry: () => void }> = ({ onRetry }) => (
  <div role="alert">
    <PublicMessage
      title="This status page is not available right now."
      action={
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      This says nothing about the services it reports on. Try again in a moment.
    </PublicMessage>
  </div>
);

/** Whether an administrator closed status pages for whoever asks. */
export const isPageClosed = (read: ReadState<unknown>): boolean =>
  read.state === "denied" || (read.state === "error" && isRefusal(read.error));

/**
 * Status pages are closed for visitors. It is the same answer for every
 * address, so it does not tell whether there is a page. A custom domain serves
 * no sign-in page, so there it asks for nothing the visitor could not do.
 */
export const PublicPagesClosed: React.FC<{ customDomain: boolean }> = ({ customDomain }) =>
  customDomain ? (
    <PublicMessage title="This address is not open to the public">
      Ask the people who run this service where to see its status.
    </PublicMessage>
  ) : (
    <PublicMessage
      title="Sign in to see status pages"
      action={
        <Button asChild>
          <a href={signInPathReturningTo({ returnPath: globalThis.location?.pathname ?? "/" })}>
            Sign in
          </a>
        </Button>
      }
    >
      They are only open to people who are signed in and may see them.
    </PublicMessage>
  );

/** {@link PublicPagesClosed} for the address this page was opened under. */
export const PublicSignIn: React.FC = () => (
  <PublicPagesClosed customDomain={Boolean(useRuntimeConfig().publicHost)} />
);

/** The page while it loads, in the shape of what it becomes. */
export const PublicSkeleton: React.FC<{
  kind: "page" | "detail";
  /** Something else on the screen says that it takes longer. */
  silent?: boolean;
}> = ({ kind, silent = false }) => (
  <div role="status" aria-busy="true" aria-label="Loading" className="space-y-5">
    {kind === "page" ? (
      <>
        <div className="mb-8 flex flex-col items-center gap-3 sm:mb-10">
          <Skeleton className="h-9 w-56 max-w-full" />
          <Skeleton variant="text" className="w-40" />
        </div>
        <Skeleton className="h-[4.5rem] w-full rounded-lg" />
        <Skeleton variant="card" className="h-48" />
        <Skeleton variant="card" className="h-32" />
      </>
    ) : (
      <>
        <Skeleton variant="text" className="w-36" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton variant="text" className="w-1/2" />
        <Skeleton variant="card" className="h-40" />
      </>
    )}
    {!silent && <StillLoading />}
  </div>
);
