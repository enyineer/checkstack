import type { Frame, Page, Request } from "playwright-core";

/**
 * The allowed hosts of a check, for the pages the browser opens. The worker
 * imports no workspace package, so the comparison of
 * `@checkstack/healthcheck-backend-api` (`assertAllowedHost`) is repeated here
 * for URLs only; `allowed-hosts.test.ts` runs both on the same cases.
 */

const normalizeHost = (host: string): string =>
  host.toLowerCase().replace(/^\[(.*)\]$/, "$1").replace(/\.$/, "");

/** The web host of `url`; undefined for `about:blank` and other pages without one. */
function webHostOf({ url }: { url: string }): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const { protocol, hostname } = new URL(url);
  return protocol === "http:" || protocol === "https:" ? normalizeHost(hostname) : undefined;
}

/** The host of `url` when it is not on the list. An empty list allows every host. */
export function disallowedHost({
  url,
  allowedHosts,
}: {
  url: string;
  allowedHosts: readonly string[];
}): string | undefined {
  if (allowedHosts.length === 0) return undefined;
  const host = webHostOf({ url });
  if (host === undefined) return undefined;
  const allowed = allowedHosts.some((entry) => {
    const pattern = normalizeHost(entry);
    return pattern.startsWith("*.") ? host.endsWith(pattern.slice(1)) : host === pattern;
  });
  return allowed ? undefined : host;
}

export const disallowedHostMessage = ({ host }: { host: string }): string =>
  `The host "${host}" is not one of the allowed hosts of this check.`;

/** Whether a request loads the page of a tab, and not a frame or a file in it. */
export function isPageRequest({ request }: { request: Request }): boolean {
  if (!request.isNavigationRequest()) return false;
  try {
    return request.frame().parentFrame() === null;
  } catch {
    // The first request of a new tab has no frame yet.
    return true;
  }
}

/** Remembers the first page the browser was kept from opening. */
export interface NavigationGuard {
  /** Whether `url` may be opened as a page. Records it when not. */
  admit: (input: { url: string }) => boolean;
  blockedHost: () => string | undefined;
  /** From now on, stop the redirects of this tab before they are followed. */
  watch: (input: { page: Page }) => Promise<void>;
  /** A page that got open all the same: close it, so that no step types into it. */
  onNavigated: (input: { page: Page; frame: Frame }) => void;
}

export function createNavigationGuard({
  allowedHosts,
}: {
  allowedHosts: readonly string[];
}): NavigationGuard {
  let blockedHost: string | undefined;
  const admit = ({ url }: { url: string }): boolean => {
    const host = disallowedHost({ url, allowedHosts });
    if (host === undefined) return true;
    blockedHost ??= host;
    return false;
  };
  return {
    admit,
    blockedHost: () => blockedHost,
    async watch({ page }) {
      if (allowedHosts.length === 0) return;
      // Playwright's own routes see the first request of a navigation only, not
      // the redirects that follow it. The browser's Fetch domain pauses each.
      const session = await page.context().newCDPSession(page);
      const { frameTree } = await session.send("Page.getFrameTree");
      session.on("Fetch.requestPaused", ({ requestId, frameId, request }) => {
        const open = frameId !== frameTree.frame.id || admit({ url: request.url });
        const answer = open
          ? session.send("Fetch.continueRequest", { requestId })
          : session.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
        // The tab can close in between; there is nothing left to answer then.
        answer.catch(() => {});
      });
      await session.send("Fetch.enable", {
        patterns: [{ resourceType: "Document", requestStage: "Request" }],
      });
    },
    onNavigated({ page, frame }) {
      if (frame === page.mainFrame() && !admit({ url: frame.url() })) {
        page.close().catch(() => {});
      }
    },
  };
}
