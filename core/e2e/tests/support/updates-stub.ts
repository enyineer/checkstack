import { createServer, type Server } from "node:http";

/**
 * A tiny GitHub-releases stub for the updates e2e spec.
 *
 * The backend's update check points at this stub through
 * `CHECKSTACK_UPDATE_CHECK_URL` (set in `playwright.config.ts`), so the spec
 * controls exactly which releases the check sees and never touches GitHub. The
 * stub runs on a fixed port so the backend, which boots once before any spec,
 * can be pointed at it up front; the spec only starts it just before it clicks
 * "Check now".
 *
 * It uses Node's `node:http` (Playwright runs specs under Node), not `Bun.serve`
 * which is not a global in the Playwright worker.
 */

export const UPDATES_STUB_PORT = 8788;

/** The URL the backend is told to query. */
export const UPDATES_STUB_URL = `http://127.0.0.1:${UPDATES_STUB_PORT}/releases`;

export interface StubRelease {
  tag: string;
  prerelease?: boolean;
  draft?: boolean;
}

export interface UpdatesStub {
  /** Replace the releases the next check will see. */
  setReleases(releases: StubRelease[]): void;
  /** Stop the server. */
  stop(): Promise<void>;
}

/** Start the stub. Call from `test.beforeAll`; stop it in `test.afterAll`. */
export function startUpdatesStub(): UpdatesStub {
  let releases: StubRelease[] = [];
  const server: Server = createServer((_req, res) => {
    const body = JSON.stringify(
      releases.map((release) => ({
        tag_name: release.tag,
        name: release.tag,
        html_url: `https://github.com/enyineer/checkstack/releases/tag/${release.tag}`,
        prerelease: release.prerelease ?? false,
        draft: release.draft ?? false,
        published_at: "2026-01-01T00:00:00Z",
      })),
    );
    res.writeHead(200, { "content-type": "application/json" });
    res.end(body);
  });
  server.listen(UPDATES_STUB_PORT, "127.0.0.1");
  return {
    setReleases(next) {
      releases = next;
    },
    stop() {
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}
