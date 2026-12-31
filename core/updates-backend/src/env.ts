/**
 * Environment overrides for the update check.
 *
 * - `CHECKSTACK_UPDATE_CHECK=off` forces the check off (shown in the UI as
 *   "Turned off by the server configuration").
 * - `CHECKSTACK_UPDATE_CHECK_URL` overrides the releases endpoint (http/https
 *   only; used by tests).
 *
 * `DO_NOT_TRACK=1` deliberately does NOT affect the update check: the check
 * sends nothing about this instance, so it is not tracking. See the docs.
 *
 * @module
 */

/** Where the check asks for releases. */
export const DEFAULT_RELEASES_URL =
  "https://api.github.com/repos/enyineer/checkstack/releases?per_page=100";

const OFF_VALUES = new Set(["off", "0", "false", "no", "disabled"]);

export interface UpdatesEnv {
  /** True when `CHECKSTACK_UPDATE_CHECK` forces the check off. */
  forceOff: boolean;
  /** The releases endpoint to query. */
  releasesUrl: string;
  /** A set but unusable env value, for a warning at startup. */
  ignored: string[];
}

/** Read the update check environment overrides. Pure: pass `process.env`. */
export function parseUpdatesEnv({
  env,
}: {
  env: Record<string, string | undefined>;
}): UpdatesEnv {
  const ignored: string[] = [];

  const raw = env.CHECKSTACK_UPDATE_CHECK?.trim().toLowerCase();
  const forceOff = raw !== undefined && OFF_VALUES.has(raw);
  if (raw !== undefined && raw !== "" && !forceOff) {
    ignored.push("CHECKSTACK_UPDATE_CHECK");
  }

  let releasesUrl = DEFAULT_RELEASES_URL;
  const rawUrl = env.CHECKSTACK_UPDATE_CHECK_URL?.trim();
  if (rawUrl !== undefined && rawUrl !== "") {
    try {
      const url = new URL(rawUrl);
      if (url.protocol === "https:" || url.protocol === "http:") {
        releasesUrl = url.toString();
      } else {
        ignored.push("CHECKSTACK_UPDATE_CHECK_URL");
      }
    } catch {
      ignored.push("CHECKSTACK_UPDATE_CHECK_URL");
    }
  }

  return { forceOff, releasesUrl, ignored };
}
